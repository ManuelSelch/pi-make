import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { type InsightsHandlers } from "../insights-contract.js";
import type { Suggestion } from "../analysis-contract.js";
import { createInsightsJev } from "./insights-jev.js";
import { createInsightsSource } from "./insights-local.js";
import { createInsightsReview } from "./insights-review.js";
import { applyPolicy, defaultPolicy, readPolicy, summarizeAnalysis } from "./insights-analysis.js";
import { auditSample, evaluatePolicy, evaluationSchema, splitSchema } from "./insights-evaluation.js";
import { assembleSuggestion, candidateQuerySchema, searchCandidates } from "./insights-suggestions.js";
import type { z } from "zod";

const unavailable = () => ({ ok: false as const, message: "Episode review storage is unavailable on the Pi Make host." });

export function insightsStatePath(agentDir: string, env: NodeJS.ProcessEnv = process.env) {
  const override = env.PI_CHAT_SESSION_INSIGHTS_DB;
  if (override && !isAbsolute(override)) throw new Error("Session Insights needs an absolute database path.");
  const port = /^\d{1,5}$/.test(env.PI_CHAT_PORT ?? "") ? env.PI_CHAT_PORT : "8788";
  return override || join(agentDir, "pi-chat", "session-insights", `${port}.sqlite`);
}

export function createInsightsHost(apiKey?: string) {
  const agentDir = resolve(process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"));
  const { scan, projectFor } = createInsightsSource({ agentDir });
  let review: ReturnType<typeof createInsightsReview> | undefined;
  function getReview() {
    return review ??= createInsightsReview({
      scan, dbPath: insightsStatePath(agentDir), provider: createInsightsJev({ agentDir, ...(apiKey !== undefined && { apiKey }) }),
    });
  }
  async function withReview<T>(operation: (handlers: ReturnType<typeof getReview>["handlers"]) => Promise<T>) {
    try { return await operation(getReview().handlers); }
    catch { return unavailable(); }
  }
  async function policies() {
    const config = await readPolicy(agentDir);
    const base = applyPolicy(defaultPolicy, config.defaults);
    return { version: `analysis-v2:${createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 12)}`,
      forProject: (id: string) => applyPolicy(base, Object.hasOwn(config.projects ?? {}, id) ? config.projects?.[id] : undefined) };
  }
  const handlers: InsightsHandlers = {
    async local({ project, refresh }) {
      try { return { ok: true, value: (await scan(project, refresh)).overview }; }
      catch { return { ok: false, message: "Could not scan local sessions. Refresh to try again." }; }
    },
    async analysis({ project }) {
      try {
        const { overview, observations } = await scan(project);
        const policy = await policies();
        const data = summarizeAnalysis(observations);
        const evidence = new Map(observations.map(row => [row.id, row]));
        try {
          const review = getReview();
          for (const row of data.projects) {
            const id = row.project.id;
            const feedback = review.feedbackFor(id);
            const minimum = policy.forProject(id).minimumSessions;
            row.improvements = review.suggestions(id).flatMap(suggestion => {
              const item = assembleSuggestion(evidence, id, suggestion, minimum);
              return item ? [{ ...item, feedback: feedback.get(item.id) ?? null }] : [];
            });
          }
        } catch { /* Approval history remains available without review storage. */ }
        const projects = data.projects.filter(row => row.approvals.length || row.improvements.length);
        return { ok: true, value: { projects, start: overview.current.start, end: overview.current.end, policyVersion: policy.version } };
      } catch (error) {
        return { ok: false, message: error instanceof Error && error.message.startsWith("Invalid Session Insights policy.")
          ? error.message : "Could not scan local improvements. Refresh to try again." };
      }
    },
    feedback: input => withReview(review => review.feedback(input)),
    review: input => withReview(review => review.review(input)),
    prepare: input => withReview(review => review.prepare(input)),
    approve: input => withReview(review => review.approve(input)),
    cancel: input => withReview(review => review.cancel(input)),
    findings: input => withReview(review => review.findings(input)),
    evidence: input => withReview(review => review.evidence(input)),
  };
  return {
    handlers, projectFor,
    async observedEvidence(project: string, id: string) {
      const row = (await scan(project)).observations.find(item => item.id === id);
      if (!row) throw new Error("Episode evidence not found in this repository.");
      const { source, request, assistant, reply } = row;
      return { source, request, assistant, reply };
    },
    async search(project: string, query: z.infer<typeof candidateQuerySchema>) {
      return searchCandidates((await scan(project)).observations, query);
    },
    async suggest(project: string, suggestion: Suggestion) {
      const { observations } = await scan(project);
      const minimum = (await policies()).forProject(project).minimumSessions;
      const item = assembleSuggestion(new Map(observations.map(row => [row.id, row])), project, suggestion, minimum);
      if (!item) throw new Error(`Use distinct current episodes with assistant context from at least ${minimum} sessions in this repository.`);
      getReview().saveSuggestion(project, suggestion);
      return { id: suggestion.id, sessions: item.sessions, episodes: item.episodes };
    },
    async sample(project: string, split: z.infer<typeof splitSchema>, limit: number) {
      return auditSample((await scan(project)).observations, split, limit);
    },
    async evaluate(project: string, input: z.infer<typeof evaluationSchema>) {
      return evaluatePolicy((await scan(project)).observations, (await policies()).forProject(project), input);
    },
    close: () => review?.close(),
  };
}
