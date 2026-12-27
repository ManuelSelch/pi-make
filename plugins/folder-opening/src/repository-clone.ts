import { z } from "zod";
import { defineRemoteContract } from "@manuelselch/pi-sdk/plugins";

const jobId = z.string().regex(/^[0-9a-f]{32}$/);
const jobResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("cloning") }),
  z.object({ status: z.literal("ready"), path: z.string().min(1) }),
  z.object({ status: z.literal("failed"), code: z.enum(["invalidUrl", "invalidJob", "busy", "destinationExists", "cloneFailed"]), message: z.string().min(1) }),
]);

export const repositoryCloneContract = defineRemoteContract({
  id: "folder-opening.clone",
  version: 1,
  methods: {
    root: { input: z.strictObject({}), output: z.object({ path: z.string().min(1), separator: z.enum(["/", "\\"]) }) },
    start: { input: z.strictObject({ id: jobId, url: z.string().min(1).max(2048) }), output: jobResult },
    status: { input: z.strictObject({ id: jobId }), output: jobResult },
  },
});

export type CloneRequest = z.infer<typeof repositoryCloneContract.methods.start.input>;
export type CloneResult = z.infer<typeof jobResult>;

const pathPart = /^[a-z0-9_~-][a-z0-9._~-]*$/i;
const host = /^(?:[a-z0-9][a-z0-9.-]*|\[[0-9a-f:]+\])$/i;
const sshUser = /^[a-z0-9_][a-z0-9._-]*$/i;

export function parseRepositoryUrl(input: string): { url: string; name: string } | undefined {
  const url = input.trim();
  if (url.length > 2048 || /[\s\\?#]/.test(url)) return;
  const scp = /^([a-z0-9_][a-z0-9._-]*)@([^:/]+):(.+)$/i.exec(url);
  let repositoryPath: string;
  if (scp) {
    if (!host.test(scp[2]!)) return;
    repositoryPath = scp[3]!;
  } else {
    const address = /^(https|ssh):\/\/[^/]+\/(.+)$/i.exec(url);
    if (!address) return;
    try {
      const parsed = new URL(url);
      if (!host.test(parsed.hostname) || parsed.password || (parsed.protocol === "https:" && parsed.username)
        || (parsed.username && !sshUser.test(parsed.username)) || /^https:\/\/[^/]*@/i.test(url)) return;
    } catch { return; }
    repositoryPath = address[2]!;
  }
  const segments = repositoryPath.replace(/^\//, "").replace(/\/$/, "").split("/");
  if (!segments.every(segment => pathPart.test(segment))) return;
  const name = segments.at(-1)?.replace(/\.git$/i, "");
  if (!name || name.length > 128 || !pathPart.test(name) || name.endsWith(".") || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) return;
  return { url, name };
}
