import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { z } from "zod";

const absolute = z.string().refine(isAbsolute);
const name = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/);
const schema = z.object({
  repository: absolute, stateFile: absolute, worktrees: absolute, pipelineModule: absolute,
  remote: name.default("origin"), branch: name.default("main"),
  githubRepository: z.string().regex(/^[\w.-]+\/[\w.-]+$/), ciWorkflow: name,
  kaneoProjectId: z.string().min(1), factoryAssigneeId: z.string().min(1), reviewerId: z.string().min(1),
  statuses: z.object({ todo: z.string(), progress: z.string(), review: z.string(), done: z.string() })
    .default({ todo: "to-do", progress: "in-progress", review: "in-review", done: "done" }),
  kaneoUrl: z.string().url(), kaneoTokenFile: absolute,
  pollMs: z.number().int().min(1_000).max(300_000).default(15_000),
  repairLimit: z.number().int().min(0).max(5).default(2),
  ciTimeoutMs: z.number().int().min(60_000).default(3_600_000),
}).superRefine((config, ctx) => {
  if (new Set(Object.values(config.statuses)).size !== 4 || config.reviewerId === config.factoryAssigneeId)
    ctx.addIssue({ code: "custom", message: "Use separate state slugs and distinct factory/reviewer accounts." });
});
export type Config = z.infer<typeof schema>;

export async function loadConfig(path: string) {
  const config = schema.parse(JSON.parse(await readFile(resolve(path), "utf8")));
  config.repository = await realpath(config.repository);
  config.pipelineModule = await realpath(config.pipelineModule);
  const binding = createHash("sha256").update(JSON.stringify(config)).digest("hex");
  return { config, binding };
}
