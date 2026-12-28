import { definePlugin } from "@manuelselch/pi-sdk/plugins";
import { insightsContract } from "../insights-contract.js";
import { createInsightsHost } from "../host/insights-host.js";
import { createInsightsSessionTools } from "../host/insights-session-tools.js";

export function createPlugin(_services: unknown, settings?: Readonly<Record<string, string | boolean>>) {
  const apiKey = typeof settings?.apiKey === "string" ? settings.apiKey : undefined;
  const insights = createInsightsHost(apiKey);
  const plugin = definePlugin({
    id: "follow-up-review", provides: [insightsContract],
    host: () => ({ setup(context) {
      context.onCleanup(insights.close);
      context.provide(insightsContract, insights.handlers);
    } }),
  });
  return { plugin, rpcContracts: [insightsContract], sessionTools: createInsightsSessionTools(insights) };
}
