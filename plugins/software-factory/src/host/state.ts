import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { checkSummary, task } from "../contract.js";

const candidate = z.object({ sha: z.string().regex(/^[a-f0-9]{40,64}$/), base: z.string().regex(/^[a-f0-9]{40,64}$/) });

export const reportSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ready") }),
  z.object({ kind: z.literal("question"), detail: z.string().trim().min(1).max(10_000) }),
  z.object({ kind: z.literal("blocker"), detail: z.string().trim().min(1).max(10_000) }),
]);
export type Report = z.infer<typeof reportSchema>;
const state = task.extend({
  step: z.enum(["claim", "implement", "merge", "check", "stage", "approval", "push", "ci", "complete", "handoff", "blocked", "resume", "review", "done", "cancelling", "cancelled"]),
  attemptId: z.string().uuid().optional(),
  hidden: z.literal(true).optional(),
  confirmPush: z.literal(true).optional(),
  pushOutcome: z.enum(["published", "not-published"]).optional(),
  since: z.number(), attempts: z.number().int().nonnegative(),
  worktree: z.string().optional(), sessionId: z.string().optional(), sessionPath: z.string().optional(),
  archivePending: z.literal(true).optional(),
  turn: z.enum(["implement", "merge"]).optional(), inTurn: z.boolean().optional(), report: reportSchema.optional(),
  request: z.string().optional(), answer: z.string().optional(),
  issue: z.enum(["local", "ci", "merge", "question", "paused", "approval", "review"]).optional(),
  returnedFrom: z.enum(["Merge", "Local checks", "Approval", "Branch CI", "CI on main"]).optional(),
  paused: z.boolean().optional(),
  branchCheck: z.object({ branch: z.string(), sha: candidate.shape.sha, started: z.number(), status: z.enum(["running", "green", "failed"]), url: z.string().url().optional() }).optional(),
  ciRecovery: z.enum(["branch", "main"]).optional(),
  candidate: candidate.optional(),
  ciUrl: z.string().url().optional(), ciStarted: z.number().optional(), reason: z.string().optional(), pipelineBusySince: z.number().optional(),
  reviewerOwns: z.boolean().optional(),
  reviewId: z.string().uuid().optional(),
  resumeTo: z.enum(["implement", "merge", "check", "push", "ci"]).optional(),
  // Approval anchors the reviewed scope; local verification tracks the current candidate separately.
  approval: z.object({ revision: z.string().uuid(), sha: z.string(), base: z.string() }).optional(),
  localCheck: candidate.extend({ configFingerprint: z.string().optional(), summary: checkSummary.optional() }).optional(),
  failedCheck: checkSummary.optional(),
  taskBrief: z.string().optional(),
});
export type Run = z.infer<typeof state>;
export const runId = (run: Run) => run.attemptId ?? run.id;
const stateFile = z.object({ binding: z.string(), runs: z.array(state).refine(runs =>
  new Set(runs.map(runId)).size === runs.length, "Duplicate Factory runs.") });

export async function writePrivateJson(file: string, body: string) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, body, { mode: 0o600, flag: "wx" });
    await rename(temporary, file);
  } finally { await rm(temporary, { force: true }); }
}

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
      // Later snapshots may include an unpersisted transition; never publish them after a write failure.
      const operation = writes.then(() => writePrivateJson(file, body));
      writes = operation;
      return operation;
    },
  };
}
