import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { type InsightsHandlers } from "../insights-contract.js";
import { createInsightsJev } from "./insights-jev.js";
import { createInsightsSource } from "./insights-local.js";
import { createInsightsReview } from "./insights-review.js";

const unavailable = () => ({ ok: false as const, message: "Episode review storage is unavailable on the Pi Make host." });

export function insightsStatePath(agentDir: string, env: NodeJS.ProcessEnv = process.env) {
  const override = env.PI_CHAT_SESSION_INSIGHTS_DB;
  if (override && !isAbsolute(override)) throw new Error("Session Insights needs an absolute database path.");
  const port = /^\d{1,5}$/.test(env.PI_CHAT_PORT ?? "") ? env.PI_CHAT_PORT : "8788";
  return override || join(agentDir, "pi-chat", "session-insights", `${port}.sqlite`);
}

export function createInsightsHost(apiKey?: string) {
  const agentDir = resolve(process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"));
  const { scan } = createInsightsSource({ agentDir });
  let review: ReturnType<typeof createInsightsReview> | undefined;
  async function withReview<T>(operation: (handlers: Omit<InsightsHandlers, "local">) => Promise<T>) {
    try {
      review ??= createInsightsReview({
        scan, dbPath: insightsStatePath(agentDir), provider: createInsightsJev({ agentDir, ...(apiKey !== undefined && { apiKey }) }),
      });
      return await operation(review.handlers);
    } catch { return unavailable(); }
  }
  const handlers: InsightsHandlers = {
    async local({ project, refresh }) {
      try { return { ok: true, value: (await scan(project, refresh)).overview }; }
      catch { return { ok: false, message: "Could not scan local sessions. Refresh to try again." }; }
    },
    review: input => withReview(review => review.review(input)),
    prepare: input => withReview(review => review.prepare(input)),
    approve: input => withReview(review => review.approve(input)),
    cancel: input => withReview(review => review.cancel(input)),
    findings: input => withReview(review => review.findings(input)),
    evidence: input => withReview(review => review.evidence(input)),
  };
  return { handlers, close: () => review?.close() };
}
