import { createHash } from "node:crypto";
import { z } from "zod";
import { policyOverridesSchema, signalSchema } from "../analysis-contract.js";
import { applyPolicy, inspectTurn, type AnalysisObservation, type Policy } from "./insights-analysis.js";

export const splitSchema = z.enum(["development", "holdout"]);
type Split = z.infer<typeof splitSchema>;
const idHash = (s: string) => createHash("sha256").update(s).digest("hex");
export const splitFor = (id: string): Split => Number.parseInt(idHash(id).slice(0, 2), 16) % 4 === 0 ? "holdout" : "development";

export function auditSample(rows: AnalysisObservation[], split: Split, limit: number) {
  const unique = new Set<string>();
  const candidates = rows.filter(row => row.assistant && splitFor(row.session.id) === split).sort((a, b) => a.id.localeCompare(b.id));
  const held = [candidates.filter(row => row.matched), candidates.filter(row => !row.matched)];
  const result: AnalysisObservation[] = [];
  for (const [i, pool] of held.entries()) {
    const quota = i === 0 ? Math.ceil(limit / 2) : limit - result.length;
    if (!quota) continue;
    let added = 0;
    for (const row of pool) {
      if (unique.has(row.session.id)) continue;
      unique.add(row.session.id);
      result.push(row);
      if (++added >= quota) break;
    }
  }
  for (const row of candidates) {
    if (result.length >= limit) break;
    if (unique.has(row.session.id)) continue;
    unique.add(row.session.id);
    result.push(row);
  }
  return result.map(({ id, session, worktree, source, request, assistant, reply, matched }) => ({ id, session, worktree, source, request, assistant, reply, matched }));
}

export const evaluationSchema = z.object({
  split: splitSchema,
  proposal: policyOverridesSchema,
  labels: z.array(z.object({ id: z.string().max(512), expected: z.array(signalSchema).max(4) }).strict()).min(1).max(100),
}).strict();

export function evaluatePolicy(rows: AnalysisObservation[], baseline: Policy, input: z.infer<typeof evaluationSchema>) {
  const selected = new Map(rows.filter(row => splitFor(row.session.id) === input.split && row.assistant).map(row => [row.id, row]));
  const proposed = applyPolicy(baseline, input.proposal);
  const ids = new Set<string>();
  const sessions = new Set<string>();
  const results = input.labels.map(({ id, expected }) => {
    const row = selected.get(id);
    if (!row || ids.has(id)) throw new Error("Each label must refer to a distinct episode in this project and split.");
    ids.add(id);
    sessions.add(row.session.id);
    const before = inspectTurn(row, baseline), after = inspectTurn(row, proposed);
    const same = (values: string[]) => new Set(expected).size === values.length && values.every(value => expected.some(label => label === value));
    return { id, expected, before, after, beforeCorrect: same(before), afterCorrect: same(after) };
  });
  return { split: input.split, episodes: results.length, sessions: sessions.size,
    beforeCorrect: results.filter(row => row.beforeCorrect).length, afterCorrect: results.filter(row => row.afterCorrect).length,
    regressions: results.filter(row => row.beforeCorrect && !row.afterCorrect).length,
    improved: results.filter(row => !row.beforeCorrect && row.afterCorrect).length, results };
}
