import { defineRemoteContract } from "@manuelselch/pi-sdk/plugins";
import { z } from "zod";

export const task = z.object({ id: z.string(), ticket: z.string(), title: z.string() });
export const phases = ["Queued", "Implementing", "Merge", "Local checks", "Approval", "Push", "CI on main", "Done"] as const;
export const boardSchema = z.object({
  status: z.enum(["unconfigured", "other-repo", "ready", "unavailable"]),
  branch: z.string(),
  active: z.array(task.extend({
    phase: z.enum(phases), since: z.number(), issue: z.enum(["local", "ci", "merge", "question", "approval", "review"]).optional(),
    canRetryChecks: z.boolean().optional(), reason: z.string().max(800).optional(), sessionId: z.string().optional(), sessionPath: z.string().optional(), ciUrl: z.string().url().optional(),
  })),
  queue: z.array(task),
  recent: z.array(task.extend({ since: z.number(), ciUrl: z.string().url().optional() })),
});
export type Board = z.infer<typeof boardSchema>;
const selection = z.object({
  kind: z.enum(["ready", "needs-mapping", "unavailable", "in-use"]),
  repository: z.string().optional(), project: z.string().optional(), branch: z.string().optional(), account: z.string().optional(),
  accounts: z.array(z.object({ id: z.string(), name: z.string() })),
});
const review = z.object({ id: z.string(), ticket: z.string(), revision: z.string(), sha: z.string(), base: z.string(), target: z.string(), patch: z.string() });
export type Selection = z.infer<typeof selection>;
export type Review = z.infer<typeof review>;
const session = z.object({ sessionId: z.string().min(1) });
const candidate = session.extend({ id: z.string().min(1), revision: z.string().uuid() });
export const factoryContract = defineRemoteContract({
  id: "software-factory", version: 2,
  methods: {
    board: { input: session, output: boardSchema },
    settings: { input: session, output: selection },
    configure: { input: session.extend({ account: z.string().min(1) }), output: selection },
    "retry-checks": { input: session.extend({ id: z.string().min(1) }), output: z.boolean() },
    review: { input: session.extend({ id: z.string().min(1) }), output: review.nullable() },
    approve: { input: candidate, output: z.boolean() },
    "request-changes": { input: candidate.extend({ feedback: z.string().trim().min(1).max(10_000) }), output: z.boolean() },
  },
});
