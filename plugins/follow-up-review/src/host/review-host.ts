import { randomUUID } from "node:crypto";
import { definePlugin } from "@manuelselch/pi-sdk/plugins";
import { reviewContract, type JobState } from "../contract.js";
import { insightsContract } from "../insights-contract.js";
import { createInsightsHost } from "./insights-host.js";
import { createLocalBridge, ReviewSetupError, type PreparedReview, type ReviewBridge, type ReviewSettings } from "./bridge.js";

export interface ReviewServices {
  getSession(sessionId: string): Promise<{ projectPath: string }>;
}
type Job = { sessionId: string; expires: number } & (
  { stage: "prepared"; frozen: PreparedReview } | { stage: "submitted"; state: JobState }
);
const minute = 60_000;
const stale = () => ({ ok: false as const, message: "This batch expired or belongs to another session. Scan again." });
const success = <T>(value: T) => ({ ok: true as const, value });

export function createReviewHandlers(services: ReviewServices, bridge: ReviewBridge = createLocalBridge(), clock = Date.now) {
  const jobs = new Map<string, Job>();
  const lifetime = new AbortController();
  let preparing = false;
  function prune() {
    for (const [id, job] of jobs) {
      if (job.expires <= clock() && !(job.stage === "submitted" && job.state.status === "running")) jobs.delete(id);
    }
  }
  function lookup(sessionId: string, jobId: string) {
    prune();
    const job = jobs.get(jobId);
    return job?.sessionId === sessionId ? job : undefined;
  }

  async function prepare({ sessionId }: { sessionId: string }) {
    prune();
    if (preparing || jobs.size >= 8) return { ok: false as const, message: "Another scan is running or too many batches are open. Try again shortly." };
    preparing = true;
    try {
      const { projectPath } = await services.getSession(sessionId);
      const frozen = await bridge.prepare(projectPath, lifetime.signal);
      if (lifetime.signal.aborted) return stale();
      if (!frozen.batch.cases.length) return success({ jobId: null, ...frozen });
      if (!frozen.batch.model.trim()) return { ok: false as const, message: "Set the explanation model in Session Insights settings or set PI_FOLLOW_UP_MODEL on the host." };
      const jobId = randomUUID();
      jobs.set(jobId, { sessionId, expires: clock() + 5 * minute, stage: "prepared", frozen });
      return success({ jobId, ...frozen });
    } catch (error) {
      return { ok: false as const, message: error instanceof ReviewSetupError ? error.message : "Unable to scan local sessions. Check the bridge path and host setup." };
    } finally { preparing = false; }
  }

  return {
    close() { lifetime.abort(); jobs.clear(); },
    prepare,
    async approve({ sessionId, jobId }: { sessionId: string; jobId: string }) {
      const job = lookup(sessionId, jobId);
      if (!job || job.stage !== "prepared") return stale();
      if ([...jobs.values()].some(entry => entry.stage === "submitted" && entry.state.status === "running")) {
        return { ok: false as const, message: "A review batch is already running. Try again after it completes." };
      }
      const state = { status: "running" } as const;
      const submitted: Job = { sessionId, expires: clock() + 10 * minute, stage: "submitted", state };
      jobs.set(jobId, submitted); // Consume before starting the subprocess, including on failure.
      void (async () => {
        try {
          const cards = await bridge.submit(job.frozen, lifetime.signal);
          submitted.state = { status: "ready", cards };
        } catch {
          submitted.state = { status: "failed", message: "The approved batch failed. Check host credentials and scan again before retrying." };
        }
      })();
      return success(state);
    },
    async cancel({ sessionId, jobId }: { sessionId: string; jobId: string }) {
      if (lookup(sessionId, jobId)?.stage !== "prepared") return stale();
      jobs.delete(jobId);
      return success(null);
    },
    async status({ sessionId, jobId }: { sessionId: string; jobId: string }) {
      const job = lookup(sessionId, jobId);
      return job?.stage === "submitted" ? success(job.state) : stale();
    },
  };
}

export function createReviewPlugin(services: ReviewServices, settings?: ReviewSettings) {
  return definePlugin({
    id: "follow-up-review", provides: [reviewContract, insightsContract],
    host: () => ({
      setup(context) {
        const insights = createInsightsHost(settings?.apiKey);
        context.onCleanup(insights.close);
        context.provide(insightsContract, insights.handlers);
        const { close, ...handlers } = createReviewHandlers(services, createLocalBridge(settings));
        context.onCleanup(close);
        context.provide(reviewContract, handlers);
      },
    }),
  });
}
