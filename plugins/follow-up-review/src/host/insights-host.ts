import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { type InsightsHandlers } from "../insights-contract.js";
import { createInsightsJev } from "./insights-jev.js";
import { createInsightsSource } from "./insights-local.js";
import { createInsightsReview } from "./insights-review.js";
import { applyPolicy, defaultPolicy, readPolicy, summarizeAnalysis } from "./insights-analysis.js";
import { auditSample, evaluatePolicy, evaluationSchema, splitSchema } from "./insights-evaluation.js";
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
    return { version: `analysis-v1:${createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 12)}`,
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
        const data = summarizeAnalysis(observations, policy.forProject);
        try {
          for (const row of data.projects) {
            const feedback = getReview().feedbackFor(row.project.id);
            for (const item of row.improvements) item.feedback = feedback.get(item.id) ?? null;
          }
        } catch { /* Local analysis remains available without saved feedback. */ }
        return { ok: true, value: { ...data, start: overview.current.start, end: overview.current.end, policyVersion: policy.version } };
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
    async sample(project: string, split: z.infer<typeof splitSchema>, limit: number) {
      return auditSample((await scan(project)).observations, split, limit);
    },
    async evaluate(project: string, input: z.infer<typeof evaluationSchema>) {
      return evaluatePolicy((await scan(project)).observations, (await policies()).forProject(project), input);
    },
    close: () => review?.close(),
  };
}
