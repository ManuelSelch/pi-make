import { z } from "zod";
import { type Improvement, type Suggestion } from "../analysis-contract.js";
import { excerpt, type AnalysisObservation } from "./insights-analysis.js";

export const candidateQuerySchema = z.object({
  terms: z.array(z.string().trim().min(3).max(100)).min(1).max(8),
  limit: z.number().int().min(1).max(20).default(8),
}).strict();

// Search the user's actual follow-ups, not tool output or agent guesses. One useful hit per session.
export function searchCandidates(rows: AnalysisObservation[], input: z.infer<typeof candidateQuerySchema>) {
  const terms = [...new Set(input.terms.map(term => term.toLowerCase()))];
  const ranked = rows.flatMap(row => {
    if (!row.assistant) return [];
    const reply = row.reply.toLowerCase();
    const hits = terms.filter(term => reply.includes(term));
    return hits.length ? [{ row, hits }] : [];
  }).reverse().sort((a, b) => b.hits.length - a.hits.length);
  const seen = new Set<string>();
  const results = [];
  for (const { row, hits } of ranked) {
    if (seen.has(row.session.id)) continue;
    seen.add(row.session.id);
    results.push({ ...excerpt(row), date: row.date, matched: row.matched, hits });
    if (results.length === input.limit) break;
  }
  return results;
}

export function assembleSuggestion(rows: ReadonlyMap<string, AnalysisObservation>, project: string, suggestion: Suggestion, minimumSessions: number): Improvement | undefined {
  const { episodes: ids, ...proposal } = suggestion;
  const selected = [...new Set(ids)].map(id => rows.get(id));
  if (selected.length !== ids.length || selected.some(row => row?.project.id !== project || !row.assistant)) return undefined;
  const sessions = new Map(selected.flatMap(row => row ? [[row.session.id, row] as const] : []));
  // Repeated turns in one session (including follow-ups) are not independent support.
  if (sessions.size < minimumSessions) return undefined;
  return { ...proposal, sessions: sessions.size, episodes: selected.length, evidence: [...sessions.values()].slice(0, 5).map(excerpt), feedback: null };
}
