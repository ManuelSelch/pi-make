import { readFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { definePlugin, type PluginAgentSessions } from "@manuelselch/pi-sdk/plugins";
import { createFactoryTracker } from "@manuelselch/pi-plugin-kaneo/host";
import { Type } from "typebox";
import { factoryContract, type Board } from "../contract.js";
import { createCommands } from "./commands.js";
import { loadConfig } from "./config.js";
import { createCoordinator } from "./coordinator.js";
import { openStore, reportSchema } from "./state.js";

export interface FactoryServices {
  getSession(id: string): Promise<{ projectPath: string; sessionPath?: string; status: "idle" | "running" | "blocked" }>;
  createSession(projectPath: string): Promise<string>;
  openSavedSession(sessionPath: string): Promise<string>;
  runSessionTurn(sessionId: string, message: string): Promise<void>;
}
const empty = (status: Board["status"]): Board => ({ status, branch: "main", active: [], queue: [], recent: [] });

export function createFactoryPlugin(services: FactoryServices, configPath = process.env.PI_FACTORY_CONFIG) {
  let factory: ReturnType<typeof createCoordinator> | undefined;
  let matches: ((path: string) => Promise<boolean>) | undefined;
  let failed = false;
  const sessionTools = (pi: Pick<ExtensionAPI, "on" | "registerTool">, sessions: PluginAgentSessions) => {
    pi.registerTool({
      name: "factory_report", label: "Report factory result",
      description: "For a managed Software Factory session only. At the end of the turn, report ready, question or blocker. Include the complete question or blocker as detail.",
      parameters: Type.Object({ kind: Type.Union([Type.Literal("ready"), Type.Literal("question"), Type.Literal("blocker")]), detail: Type.Optional(Type.String()) }),
      async execute(_call, value, _signal, _update, ctx) {
        const id = sessions.viewSessionId(ctx.sessionManager.getSessionId());
        const report = reportSchema.parse(value);
        if (!id || !await factory?.report(id, report)) throw new Error("No running factory turn can accept this result.");
        return { content: [{ type: "text", text: report.kind === "ready" ? "Ready for integration and checks." : report.detail }], details: {} };
      },
    });
    pi.on("tool_call", (event, ctx) => {
      const id = sessions.viewSessionId(ctx.sessionManager.getSessionId());
      if (id && factory?.managesTurn(id) && ["ask_user", "quiz", "pipeline_configure"].includes(event.toolName))
        return { block: true, reason: "Use factory_report with a question or blocker so the Factory can pause and release this worker." };
    });
    pi.on("input", async (event, ctx) => {
      if (!factory || sessions.signal.aborted || event.source === "extension" || event.images?.length || event.text.startsWith("/") || event.text.startsWith("!")) return;
      const id = sessions.viewSessionId(ctx.sessionManager.getSessionId());
      if (!id) return;
      const path = ctx.sessionManager.getSessionFile();
      if (path) await factory.bindBlockedSession(path, id);
      if (await factory.answer(id, event.text)) return { action: "handled" };
    });
  };
  const plugin = definePlugin({
    id: "software-factory", provides: [factoryContract],
    host: async () => ({ async setup(context) {
      context.provide(factoryContract, { async board({ sessionId }) {
        if (!factory || !matches) return empty(failed ? "unavailable" : "unconfigured");
        const session = await services.getSession(sessionId);
        return await matches(session.projectPath) ? factory.board() : empty("other-repo");
      } });
      if (!configPath) return;
      const controller = new AbortController();
      let timer: ReturnType<typeof setInterval> | undefined;
      context.onCleanup(() => { controller.abort(); clearInterval(timer); factory = undefined; });
      try {
        const { config, binding } = await loadConfig(configPath);
        const apiKey = (await readFile(config.kaneoTokenFile, "utf8")).trim();
        if (!apiKey) throw new Error("Missing Kaneo token.");
        const store = await openStore(config.stateFile, binding);
        const tracker = createFactoryTracker(config.kaneoProjectId, { apiUrl: config.kaneoUrl, apiKey });
        const commands = createCommands(config, controller.signal);
        matches = commands.inRepository;
        const loop = createCoordinator({
          ...store, ...commands, tracker, stopped: () => context.signal.aborted || controller.signal.aborted,
          describe() { return { ...config.statuses, branch: config.branch, factory: config.factoryAssigneeId, reviewer: config.reviewerId, retries: config.repairLimit, ciTimeoutMs: config.ciTimeoutMs }; },
          async session(run) {
            if (!run.worktree) throw new Error("Factory worktree unavailable.");
            let id = run.sessionId;
            const existing = id ? await services.getSession(id).catch(() => undefined) : undefined;
            if (existing?.projectPath !== run.worktree) id = undefined;
            if (!id) id = run.sessionPath ? await services.openSavedSession(run.sessionPath) : await services.createSession(run.worktree);
            const opened = await services.getSession(id);
            if (opened.projectPath !== run.worktree || opened.status !== "idle") throw new Error("Factory session is not ready.");
            return { sessionId: id, sessionPath: opened.sessionPath };
          },
          async prompt(id, message) {
            try { await services.runSessionTurn(id, message); }
            finally {
              const session = await services.getSession(id).catch(() => undefined);
              const active = store.runs.find(run => run.sessionId === id);
              if (!controller.signal.aborted && active && session?.sessionPath) { active.sessionPath = session.sessionPath; await store.save(); }
            }
          },
        });
        factory = loop;
        timer = setInterval(() => { void loop.tick(); }, config.pollMs);
        timer.unref();
      } catch {
        failed = true;
      }
    } }),
  });
  return { plugin, rpcContracts: [factoryContract], sessionTools };
}
export { factoryContract };
