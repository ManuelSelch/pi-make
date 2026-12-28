import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { insightsContract, type InsightsHandlers } from "../../../insights-contract.js";

export function insightsRpc(request: PluginUIHost["request"]): InsightsHandlers {
  return {
    local: input => request(client => client.plugin(insightsContract).local(input)),
    review: input => request(client => client.plugin(insightsContract).review(input)),
    investigations: input => request(client => client.plugin(insightsContract).investigations(input)),
    decide: input => request(client => client.plugin(insightsContract).decide(input)),
    analysis: input => request(client => client.plugin(insightsContract).analysis(input)),
    feedback: input => request(client => client.plugin(insightsContract).feedback(input)),
    prepare: input => request(client => client.plugin(insightsContract).prepare(input)),
    approve: input => request(client => client.plugin(insightsContract).approve(input)),
    cancel: input => request(client => client.plugin(insightsContract).cancel(input)),
    findings: input => request(client => client.plugin(insightsContract).findings(input)),
    evidence: input => request(client => client.plugin(insightsContract).evidence(input)),
  };
}

export type Result<T> = { ok: true; value: T } | { ok: false; message: string };
export interface Query<T> { data?: T; error?: string; pending?: boolean }
