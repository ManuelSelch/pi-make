import { defineRemoteContract } from "@manuelselch/pi-sdk/plugins";
import { z } from "zod";
import { decisionSchema, stages, trackedSchema } from "./tracking-contract.js";
import { analysisSchema, feedbackSchema, improvementIdSchema } from "./analysis-contract.js";

const count = z.number().int().nonnegative();
const key = z.string().min(1).max(512);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const project = key.nullable();
const label = z.object({ id: key, label: z.string() }).strict();
const scope = z.object({ project }).strict();
const target = z.object({ id: z.uuid() }).strict();
const failure = z.object({ ok: z.literal(false), message: z.string() }).strict();
function result<T extends z.ZodType>(value: T) {
  return z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), value }).strict(), failure]);
}

const period = z.object({ start: date, end: date, daily: z.array(count).length(30) }).strict();
export const replyLabels = ["Accepted / continued", "Asked a question", "Requested a change", "Reported a problem", "Other / unclear"] as const;
export const actionLabels = ["Proposed a plan", "Handed off a change", "Reported a check"] as const;
export const outcomeLabels = ["Missed requirement", "New refinement", "Clarification", "No clear finding", "Other correction"] as const;
export const localOverviewSchema = z.object({
  generatedAt: z.number(), ruleVersion: z.string(), projects: z.array(label),
  current: period, previous: period, today: z.object({ date, count }).strict(),
  replies: z.array(z.object({ action: z.enum(actionLabels), counts: z.array(count).length(replyLabels.length) }).strict()),
}).strict();
export const evidenceRowSchema = z.object({
  role: z.enum(["user", "assistant", "toolResult"]), text: z.string().min(1).max(960),
}).strict();
export const episodeSchema = z.object({
  id: key, date, title: z.string(), project: label, worktree: label, session: label,
  source: z.string().startsWith("file:///").max(4096),
}).strict();
const preparedEpisode = episodeSchema.extend({ evidence: z.array(evidenceRowSchema).min(1).max(7) });
export const modelSchema = z.object({ provider: z.string(), model: z.string(), rubric: z.string() }).strict();
export const jobSchema = z.object({
  id: z.uuid(), status: z.enum(["running", "complete", "interrupted"]), total: count, completed: count, failed: count,
}).strict();
export const reviewOverviewSchema = z.object({
  available: z.boolean(), message: z.string().nullable(), eligible: count, reviewed: count, findings: count,
  outcomes: z.array(z.object({ project: label, counts: z.array(count).length(outcomeLabels.length) }).strict()),
  patterns: z.array(z.object({ label: z.string(), count, worktrees: count }).strict()),
  job: jobSchema.nullable(),
}).strict();
export const findingSchema = z.object({
  episode: episodeSchema, outcome: z.enum(outcomeLabels), pattern: z.string().nullable(), model: modelSchema,
}).strict();
const filters = scope.extend({ worktree: key.nullable(), session: key.nullable(), page: z.number().int().min(1).max(10_000) });
const findings = z.object({ items: z.array(findingSchema), count, pageSize: z.number().int().positive(), options: z.object({
  projects: z.array(label), worktrees: z.array(label), sessions: z.array(label),
}).strict() }).strict();
const consent = z.object({ id: z.uuid().nullable(), reused: count, model: modelSchema.nullable(), episodes: z.array(preparedEpisode).max(40) }).strict();

export const insightsContract = defineRemoteContract({
  id: "follow-up-review.insights", version: 1,
  methods: {
    local: { input: scope.extend({ refresh: z.boolean() }), output: result(localOverviewSchema) },
    review: { input: scope, output: result(reviewOverviewSchema) },
    investigations: { input: scope, output: result(z.array(trackedSchema)) },
    decide: { input: decisionSchema, output: result(z.enum(stages)) },
    analysis: { input: scope, output: result(analysisSchema) },
    feedback: { input: z.object({ project: key, signal: improvementIdSchema, value: feedbackSchema.nullable() }).strict(), output: result(z.null()) },
    prepare: { input: scope.extend({ limit: z.number().int().min(1).max(40).optional(), episodes: z.array(key).min(1).max(3).optional() }), output: result(consent) },
    approve: { input: target, output: result(jobSchema) },
    cancel: { input: target, output: result(z.null()) },
    findings: { input: filters, output: result(findings) },
    evidence: { input: z.object({ id: key, project: key.optional() }).strict(), output: result(z.array(evidenceRowSchema)) },
  },
});

export type LocalOverview = z.infer<typeof localOverviewSchema>;
export type ReviewOverview = z.infer<typeof reviewOverviewSchema>;
export type ModelIdentity = z.infer<typeof modelSchema>;
export type EvidenceRow = z.infer<typeof evidenceRowSchema>;
export type Episode = z.infer<typeof episodeSchema>;
export type PreparedEpisode = z.infer<typeof preparedEpisode>;
export type ReviewJob = z.infer<typeof jobSchema>;
export type Finding = z.infer<typeof findingSchema>;
export type Findings = z.infer<typeof findings>;
export type FindingsFilters = z.infer<typeof filters>;
export type Consent = z.infer<typeof consent>;
export type InsightsHandlers = { [K in keyof typeof insightsContract.methods]: (input: z.infer<typeof insightsContract.methods[K]["input"]>) =>
  Promise<z.infer<typeof insightsContract.methods[K]["output"]>> };
