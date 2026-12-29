import { definePlugin, type HostPluginContext } from "@manuelselch/pi-sdk/plugins";
import { kaneoContract } from "../contract.js";
import { createKaneoHost, type KaneoServices } from "./host.js";
import type { KaneoOptions } from "./api.js";
import { createFactoryConnection, kaneoFactoryContract } from "./factory-connection.js";

export function createKaneoPlugin(services: KaneoServices, options: KaneoOptions = {}) {
  return definePlugin({
    id: "kaneo", provides: [kaneoContract, kaneoFactoryContract],
    host: async () => ({ setup(ctx: HostPluginContext) {
      ctx.provide(kaneoContract, createKaneoHost(services, options));
      ctx.provide(kaneoFactoryContract, createFactoryConnection(options));
    } }),
  });
}
export * from "../contract.js";
export { suggestedWorktreeName, taskWorktreePrompt } from "../task-worktree.js";
export type { KaneoOptions } from "./api.js";
export { kaneoFactoryContract, type FactoryKaneoScope } from "./factory-connection.js";
export { createKaneoHost, type KaneoServices } from "./host.js";
