import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { task } from "../contract.js";

export const reportSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ready") }),
  z.object({ kind: z.literal("question"), detail: z.string().trim().min(1).max(10_000) }),
  z.object({ kind: z.literal("blocker"), detail: z.string().trim().min(1).max(10_000) }),
]);
export type Report = z.infer<typeof reportSchema>;
const state = task.extend({
  step: z.enum(["claim", "implement", "merge", "check", "push", "ci", "complete", "handoff", "blocked", "resume", "review", "done"]),
  since: z.number(), attempts: z.number().int().nonnegative(),
  worktree: z.string().optional(), sessionId: z.string().optional(), sessionPath: z.string().optional(),
  turn: z.enum(["implement", "merge"]).optional(), inTurn: z.boolean().optional(), report: reportSchema.optional(),
  request: z.string().optional(), answer: z.string().optional(),
  issue: z.enum(["local", "ci", "merge", "question", "review"]).optional(),
  candidate: z.object({ sha: z.string().regex(/^[a-f0-9]{40,64}$/), base: z.string().regex(/^[a-f0-9]{40,64}$/) }).optional(),
  ciUrl: z.string().url().optional(), ciStarted: z.number().optional(), reason: z.string().optional(),
  reviewerOwns: z.boolean().optional(),
});
export type Run = z.infer<typeof state>;
const stateFile = z.object({ binding: z.string(), runs: z.array(state) });

export async function openStore(file: string, binding: string) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const raw = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  const saved = raw === undefined ? { binding, runs: [] } : stateFile.parse(JSON.parse(raw));
  if (saved.binding !== binding) throw new Error("Factory state belongs to another configuration.");
  let writes = Promise.resolve();
  return {
    runs: saved.runs,
    save() {
      const body = JSON.stringify(saved);
      const operation = writes.catch(() => undefined).then(async () => {
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
          await writeFile(temporary, body, { mode: 0o600, flag: "wx" });
          await rename(temporary, file);
        } finally { await rm(temporary, { force: true }); }
      });
      writes = operation;
      return operation;
    },
  };
}
