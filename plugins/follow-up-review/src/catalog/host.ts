import { createReviewPlugin, type ReviewServices } from "../host/review-host.js";
import { reviewContract } from "../contract.js";
import { insightsContract } from "../insights-contract.js";
import { createInsightsHost } from "../host/insights-host.js";
import { createInsightsSessionTools } from "../host/insights-session-tools.js";

export function createPlugin(services: ReviewServices, settings?: Readonly<Record<string, string | boolean>>) {
  const { explanationModel, apiKey } = settings ?? {};
  const options = {
    ...(typeof explanationModel === "string" && { explanationModel }),
    ...(typeof apiKey === "string" && { apiKey }),
  };
  const insights = createInsightsHost(options.apiKey);
  return { plugin: createReviewPlugin(services, options, insights), rpcContracts: [reviewContract, insightsContract], sessionTools: createInsightsSessionTools(insights) };
}
