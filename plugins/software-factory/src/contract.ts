import { defineRemoteContract } from "@manuelselch/pi-sdk/plugins";
import { z } from "zod";

export const task = z.object({ id: z.string(), ticket: z.string(), title: z.string() });
export const checkSummary = z.object({
  mode: z.enum(["task", "incremental", "full"]),
  suites: z.array(z.object({ name: z.string(), status: z.enum(["passed", "failed", "reused", "skipped", "not-run"]) })),
});
export type CheckSummary = z.infer<typeof checkSummary>;
const runEvidence = { approved: z.boolean().optional(), localChecks: checkSummary.optional() };
export const phases = ["Queued", "Working", "Merge", "Local checks", "Approval", "Branch CI", "Push", "CI on main", "Done"] as const;
export const boardSchema = z.object({
  status: z.enum(["unconfigured", "other-repo", "ready", "unavailable"]),
  branch: z.string(),
  active: z.array(task.extend({
    ...runEvidence, phase: z.enum(phases), since: z.number(), issue: z.enum(["local", "ci", "merge", "question", "paused", "approval", "review"]).optional(),
    returnedFrom: z.enum(["Merge", "Local checks", "Approval", "Branch CI", "CI on main"]).optional(),
    approvalRevision: z.string().uuid().optional(), paused: z.boolean().optional(), canPause: z.boolean().optional(), canRecheckCi: z.boolean().optional(),
    featureBranch: z.string().optional(), branchCiStatus: z.enum(["running", "green", "failed"]).optional(), branchCiUrl: z.string().url().optional(),
    replyQueued: z.boolean().optional(), cancelling: z.boolean().optional(), confirmingPush: z.boolean().optional(), canRetryChecks: z.boolean().optional(),
    reason: z.string().max(800).optional(), sessionId: z.string().optional(), sessionPath: z.string().optional(), ciUrl: z.string().url().optional(),
  })),
  queue: z.array(task),
  recent: z.array(task.extend({
    ...runEvidence, outcome: z.enum(["done", "cancelled"]), since: z.number(), ciUrl: z.string().url().optional(),
    sessionId: z.string().optional(), sessionPath: z.string().optional(), canRestart: z.boolean().optional(),
    pushOutcome: z.enum(["published", "not-published"]).optional(),
  })),
});
export type Board = z.infer<typeof boardSchema>;
const sessionRun = z.object({ status: boardSchema.shape.status, run: boardSchema.shape.active.element });
export type SessionRun = z.infer<typeof sessionRun>;
const repositoryBoard = z.object({ repositoryId: z.string().min(1), repository: z.string(), board: boardSchema });
const homeBoard = z.object({ status: z.enum(["ready", "unavailable"]), repositories: z.array(repositoryBoard) });
export type HomeBoard = z.infer<typeof homeBoard>;
const selection = z.object({
  kind: z.enum([
    "ready", "needs-mapping", "unavailable", "in-use", "conflict", "kaneo-unavailable", "account-unavailable",
    "invalid-checkout", "invalid-origin", "origin-unreachable", "default-branch-unavailable",
    "missing-workflow", "ambiguous-workflow", "unsupported-workflow", "pipeline-unavailable", "save-failed",
  ]),
  repository: z.string().optional(), project: z.string().optional(), branch: z.string().optional(), account: z.string().optional(),
  accounts: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type Selection = z.infer<typeof selection>;
const repositorySettings = z.object({
  status: z.enum(["ready", "unavailable"]), mappingsAvailable: z.boolean(),
  mapped: z.array(z.object({ repositoryId: z.string(), label: z.string() })),
  configured: z.array(z.object({
    repositoryId: z.string(), repository: z.string(), branch: z.string(), project: z.string(), account: z.string(),
    state: z.enum(["idle", "busy", "unavailable"]),
  })),
});
export type RepositorySettings = z.infer<typeof repositorySettings>;
const session = z.object({ sessionId: z.string().min(1) });
const repository = z.object({ repositoryId: z.string().min(1) });
export type RunScope = z.infer<typeof session> | z.infer<typeof repository>;
const actionInput = <T extends z.ZodRawShape>(shape: T) => z.union([session.extend(shape).strict(), repository.extend(shape).strict()]);
const run = { id: z.string().min(1) };
const candidate = { ...run, revision: z.string().uuid() };
export const factoryContract = defineRemoteContract({
  id: "software-factory", version: 9,
  methods: {
    board: { input: session, output: boardSchema },
    "session-run": { input: session, output: sessionRun.nullable() },
    "home-board": { input: z.object({}), output: homeBoard },
    "repository-settings": { input: z.object({}), output: repositorySettings },
    settings: { input: repository, output: selection },
    configure: { input: repository.extend({ account: z.string().min(1) }), output: selection },
    "remove-repository": { input: repository, output: z.enum(["removed", "in-use", "unavailable"]) },
    "reload-queue": { input: repository, output: z.boolean() },
    "retry-checks": { input: actionInput(run), output: z.boolean() },
    "pause-run": { input: actionInput({ ...run, paused: z.boolean() }), output: z.boolean() },
    "recheck-ci": { input: actionInput(run), output: z.boolean() },
    "cancel-run": { input: actionInput(run), output: z.boolean() },
    "remove-run": { input: actionInput(run), output: z.boolean() },
    "restart-run": { input: actionInput(run), output: z.boolean() },
    approve: { input: actionInput(candidate), output: z.boolean() },
  },
});
