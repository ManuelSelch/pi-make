import { createWorktreesPlugin, worktreesContract, type WorktreesServices } from "../host/index.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { PluginAgentSessions } from "@manuelselch/pi-sdk/plugins";
import { createWorktreeSessionTools } from "../host/session-tools.js";
import { registerWorktreeCommands } from "../host/commands/worktree-commands.js";
import { createWorktreeController } from "../host/commands/worktree-controller.js";
import { registerWorktreeTools } from "../host/commands/worktree-tools.js";

const registerHandoffs = createWorktreeSessionTools();
function sessionTools(pi: Pick<ExtensionAPI, "on" | "registerTool" | "registerCommand">, sessions: PluginAgentSessions) {
  const controller = createWorktreeController();
  registerWorktreeCommands(pi, controller, sessions.signal);
  registerWorktreeTools(pi, controller);
  registerHandoffs(pi, sessions);
}

export function createPlugin(services: WorktreesServices) {
  return { plugin: createWorktreesPlugin(services), rpcContracts: [worktreesContract], sessionTools };
}
