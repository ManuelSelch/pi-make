import { createReviewPlugin, type ReviewServices } from "../host/review-host.js";
import { reviewContract } from "../contract.js";

export function createPlugin(services: ReviewServices, settings?: Readonly<Record<string, string | boolean>>) {
  const { explanationModel, apiKey } = settings ?? {};
  const options = {
    ...(typeof explanationModel === "string" && { explanationModel }),
    ...(typeof apiKey === "string" && { apiKey }),
  };
  return { plugin: createReviewPlugin(services, options), rpcContracts: [reviewContract] };
}
