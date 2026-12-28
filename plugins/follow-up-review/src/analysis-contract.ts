import { z } from "zod";

export const signalIds = ["verification-scope", "compact-ui", "mixed-approval", "tool-cost"] as const;
export const signalSchema = z.enum(signalIds);
export type Signal = z.infer<typeof signalSchema>;
const label = z.object({ id: z.string(), label: z.string() }).strict();
const count = z.number().int().nonnegative();
export const feedbackSchema = z.enum(["kept", "dismissed"]);
export const improvementIdSchema = z.string().regex(/^suggestion:[a-z0-9][a-z0-9-]{2,62}$/);
const kind = z.enum(["Prompt", "Automation", "Classifier"]);
export const suggestionSchema = z.object({
  id: improvementIdSchema, kind, title: z.string().trim().min(12).max(120),
  user: z.string().trim().min(12).max(500), agent: z.string().trim().min(12).max(500), next: z.string().trim().min(12).max(650),
  checked: z.string().trim().min(16).max(600),
  episodes: z.array(z.string().regex(/^episode:[a-f0-9]{64}$/)).min(2).max(20),
}).strict();
export type Suggestion = z.infer<typeof suggestionSchema>;
const evidence = z.object({
  id: z.string(), source: z.string().startsWith("file:///"), session: label, worktree: label,
  request: z.string().max(960), assistant: z.string().max(960), reply: z.string().max(960),
}).strict();
const improvement = z.object({
  id: improvementIdSchema, kind, title: z.string(), user: z.string(), agent: z.string(), next: z.string(), checked: z.string(),
  sessions: count, episodes: count, evidence: z.array(evidence).max(5), feedback: feedbackSchema.nullable(),
}).strict();
const approval = z.object({
  feature: z.string(), direct: count, afterDiscussion: count, revisedAndApproved: count, revisedNotApproved: count, open: count, observed: count,
  examples: z.array(evidence.extend({ decision: z.enum(["approved", "revision", "question", "other"]) })).max(8),
}).strict();
export const analysisSchema = z.object({
  start: z.string(), end: z.string(), policyVersion: z.string(),
  coverage: z.object({ projects: count, worktrees: count, sessions: count, prompts: count, followUps: count, reviewed: count, diagnostics: count }).strict(),
  storageWarning: z.string().nullable(),
  projects: z.array(z.object({ project: label, improvements: z.array(improvement), approvals: z.array(approval) }).strict()),
}).strict();
export type RepositoryAnalysis = z.infer<typeof analysisSchema>;
export type Improvement = z.infer<typeof improvement>;
export type Feedback = z.infer<typeof feedbackSchema>;

// Literal phrases only. Never accept regular expressions or executable rule code from an agent.
export const policyOverridesSchema = z.object({
  minimumSessions: z.number().int().min(2).max(20).optional(),
  phrases: z.partialRecord(signalSchema, z.array(z.string().trim().min(4).max(100)).max(12)).optional(),
}).strict();
export const policyFileSchema = z.object({
  version: z.literal(1), defaults: policyOverridesSchema.optional(),
  projects: z.record(z.string().min(1).max(512), policyOverridesSchema).optional(),
}).strict();
export type PolicyOverrides = z.infer<typeof policyOverridesSchema>;
