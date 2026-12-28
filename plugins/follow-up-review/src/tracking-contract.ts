import { z } from "zod";

export const operations = ["pipeline-json", "pipeline-direct", "pipeline-plain", "browser-body", "browser-expression", "edit-short", "edit-long"] as const;
export const stages = ["Proposed", "Accepted", "Tracking", "Evaluated", "Dismissed"] as const;
export const outcomes = ["Insufficient evidence", "Effective", "Ineffective"] as const;
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{2,62}$/);
const key = z.string().min(1).max(512);
const counts = z.object({ failures: z.number().int().nonnegative(), events: z.number().int().nonnegative() }).strict();
const measurement = counts.extend({ start: z.iso.date(), end: z.iso.date() });
const label = z.object({ id: key, label: z.string() }).strict();
const detail = z.string().trim().min(10).max(800);
export const draftSchema = z.object({
  id, title: z.string().trim().min(8).max(140), summary: detail, change: detail, counter: detail,
  evidence: z.array(key).min(2).max(12),
  metric: z.union([z.object({ operation: z.enum(operations) }).strict(), counts.extend({ manual: z.string().trim().min(5).max(160) })]),
  targetPercent: z.number().min(0).lt(100), minimum: z.number().int().min(2).max(100000),
}).strict();
export const decisionSchema = z.object({
  project: key, id, revision: z.number().int().positive(), action: z.enum(["accept", "dismiss", "undo", "implement", "evaluate", "reopen"]),
  note: z.string().trim().min(1).max(800).optional(), outcome: z.enum(outcomes).optional(), observed: counts.optional(),
}).strict();
const reference = z.object({ id: key, date: z.iso.date(), session: key, worktree: z.string() }).strict();
const history = z.object({ date: z.iso.date(), stage: z.enum(stages), note: z.string().optional(), outcome: z.enum(outcomes).optional(), snapshot: measurement.optional() }).strict();
export const investigationSchema = draftSchema.extend({
  project: label, stage: z.enum(stages), baseline: measurement, implemented: z.iso.date().optional(),
  evidence: z.array(reference), history: z.array(history).min(1),
});
export const trackedSchema = investigationSchema.extend({ after: measurement.nullable(), evidence: z.array(reference.extend({ excerpt: z.string().optional() })) });
export type InvestigationDraft = z.infer<typeof draftSchema>;
export type Investigation = z.infer<typeof investigationSchema>;
export type Tracked = z.infer<typeof trackedSchema>;
export type Decision = z.infer<typeof decisionSchema>;
export type Measurement = z.infer<typeof measurement>;
