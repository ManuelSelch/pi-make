import { basename } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { definePlugin, type PluginAgentSessions, type RemoteContractClient } from "@manuelselch/pi-sdk/plugins";
import { kaneoFactoryContract } from "@manuelselch/pi-plugin-kaneo/host";
import { Type } from "typebox";
import { factoryContract, type Board, type Selection } from "../contract.js";
import { createCommands } from "./commands.js";
import { discoverTarget, homePaths, type HomeSetup } from "./config.js";
import { createCoordinator } from "./coordinator.js";
import { openStore, reportSchema } from "./state.js";

export interface FactoryServices {
  getSession(id: string): Promise<{ projectPath: string; sessionPath?: string; status: "idle" | "running" | "blocked" }>;
  createSession(projectPath: string): Promise<string>;
  openSavedSession(sessionPath: string): Promise<string>;
  runSessionTurn(sessionId: string, message: string): Promise<void>;
}
const empty = (status: Board["status"]): Board => ({ status, branch: "main", active: [], queue: [], recent: [] });
const missing = (kind: Selection["kind"]): Selection => ({ kind, accounts: [] });
type Kaneo = RemoteContractClient<typeof kaneoFactoryContract>;
type ActiveSetup = { loop: ReturnType<typeof createCoordinator>; matches: (path: string) => Promise<boolean>; stop(): void; verified(): boolean };

export function createFactoryPlugin(services: FactoryServices, agentDirectory?: string) {
  let factory: ReturnType<typeof createCoordinator> | undefined;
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
    id: "software-factory", provides: [factoryContract], requires: [kaneoFactoryContract],
    host: async () => ({ async setup(context) {
      const paths = homePaths(agentDirectory);
      const kaneo = context.consume(kaneoFactoryContract);
      let saved: HomeSetup | undefined;
      let active: ActiveSetup | undefined;
      let failed = false;
      let configuring = false;
      context.onCleanup(() => { active?.stop(); active = undefined; factory = undefined; });

      async function start(setup: HomeSetup) {
        const { config, binding } = await paths.runtime(setup);
        const store = await openStore(config.stateFile, binding);
        if (context.signal.aborted) throw new Error("Factory stopped.");
        const controller = new AbortController();
        const commands = createCommands(config, controller.signal);
        const tracker = trackerFor(kaneo, setup.scope);
        let verified = false;
        let verifying = false;
        const loop = createCoordinator({
          ...store, ...commands, tracker, stopped: () => context.signal.aborted || controller.signal.aborted,
          describe() { return { ...config.statuses, branch: config.branch, target: `${config.remote}/${config.branch}`, factory: config.factoryAssigneeId, reviewer: config.reviewerId, retries: config.repairLimit, ciTimeoutMs: config.ciTimeoutMs }; },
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
              const run = store.runs.find(item => item.sessionId === id);
              if (!controller.signal.aborted && run && session?.sessionPath) { run.sessionPath = session.sessionPath; await store.save(); }
            }
          },
        });
        const timer = setInterval(() => { void tick(); }, config.pollMs);
        timer.unref();
        async function tick() {
          if (configuring || controller.signal.aborted || context.signal.aborted) return;
          if (!verified) {
            if (verifying) return;
            verifying = true;
            try {
              const current = await kaneo.setup({ projectPath: config.repository });
              verified = !!current && sameScope(current.scope, setup.scope) && current.reviewerId === setup.reviewerId &&
                current.accounts.some(account => account.id === setup.account) && JSON.stringify(current.statuses) === JSON.stringify(setup.statuses);
            } catch { verified = false; }
            finally { verifying = false; }
          }
          if (verified && !controller.signal.aborted) await loop.tick();
        }
        return { loop, matches: commands.inRepository, verified: () => verified, stop: () => { controller.abort(); clearInterval(timer); } };
      }
      async function scope(sessionId: string) {
        const session = await services.getSession(sessionId);
        const current = active;
        return current && await current.matches(session.projectPath) && current === active ? current : undefined;
      }
      const selection = (setup: Awaited<ReturnType<Kaneo["setup"]>>, target: HomeSetup["target"], account?: string): Selection => setup ? {
        kind: "ready", repository: basename(target.repository), project: setup.project, branch: target.branch, accounts: setup.accounts,
        ...(account ? { account } : {}),
      } : missing("needs-mapping");

      context.provide(factoryContract, {
        async board({ sessionId }): Promise<Board> {
          if (!active) return empty(failed ? "unavailable" : "unconfigured");
          const current = await scope(sessionId);
          if (!current) return empty("other-repo");
          const board = current.loop.board();
          return current.verified() ? board : { ...board, status: "unavailable" };
        },
        async settings({ sessionId }) {
          try {
            const session = await services.getSession(sessionId);
            const mapped = await kaneo.setup({ projectPath: session.projectPath });
            if (!mapped) return missing("needs-mapping");
            const match = saved && sameScope(saved.scope, mapped.scope) ? saved : undefined;
            if (saved && !match && active && !active.loop.canReconfigure()) return missing("in-use");
            return selection(mapped, match?.target ?? await discoverTarget(session.projectPath), match?.reviewerId === mapped.reviewerId ? match.account : undefined);
          } catch { return missing("unavailable"); }
        },
        async configure({ sessionId, account }) {
          if (configuring) return missing("in-use");
          configuring = true;
          try {
            const session = await services.getSession(sessionId);
            const mapped = await kaneo.setup({ projectPath: session.projectPath });
            if (!mapped) return missing("needs-mapping");
            if (!mapped.accounts.some(entry => entry.id === account)) return missing("unavailable");
            if (saved && sameScope(saved.scope, mapped.scope) && saved.account === account && saved.reviewerId === mapped.reviewerId &&
              JSON.stringify(saved.statuses) === JSON.stringify(mapped.statuses) && active) return selection(mapped, saved.target, account);
            if (active && !active.loop.canReconfigure()) return missing("in-use");
            const target = await discoverTarget(session.projectPath);
            if (active && !active.loop.canReconfigure()) return missing("in-use");
            const setup: HomeSetup = { target, scope: mapped.scope, account, reviewerId: mapped.reviewerId, statuses: mapped.statuses };
            const replacement = await start(setup);
            try { await paths.save(setup); }
            catch (error) { replacement.stop(); throw error; }
            if (context.signal.aborted) { replacement.stop(); return missing("unavailable"); }
            active?.stop(); active = replacement; factory = active.loop; saved = setup; failed = false;
            return selection(mapped, target, account);
          } catch { return missing("unavailable"); }
          finally { configuring = false; }
        },
        async "retry-checks"({ sessionId, id }) {
          const current = await scope(sessionId);
          return current?.verified() ? current.loop.retryChecks(id).catch(() => false) : false;
        },
        async review({ sessionId, id }) {
          const current = await scope(sessionId);
          return current?.verified() ? current.loop.review(id).catch(() => null) : null;
        },
        async approve({ sessionId, id, revision }) {
          const current = await scope(sessionId);
          return current?.verified() ? current.loop.decide(id, revision).catch(() => false) : false;
        },
        async "request-changes"({ sessionId, id, revision, feedback }) {
          const current = await scope(sessionId);
          return current?.verified() ? current.loop.decide(id, revision, feedback).catch(() => false) : false;
        },
      });
      try {
        saved = await paths.read();
        if (saved) { active = await start(saved); factory = active.loop; }
      } catch { failed = true; }
    } }),
  });
  return { plugin, rpcContracts: [factoryContract], sessionTools };
}

function sameScope(left: HomeSetup["scope"], right: HomeSetup["scope"]) {
  return left.instance === right.instance && left.repository === right.repository && left.workspaceId === right.workspaceId && left.projectId === right.projectId;
}
function trackerFor(kaneo: Kaneo, scope: HomeSetup["scope"]) {
  return {
    queue: (status: string, assignee: string) => kaneo.queue({ scope, status, assignee }),
    lookup: (id: string) => kaneo.lookup({ scope, id }),
    description: (id: string) => kaneo.description({ scope, id }),
    async move(id: string, status: string, currentStatus: string, assignee: string) { await kaneo.move({ scope, id, status, currentStatus, assignee }); },
    async assign(id: string, user: string, status: string, currentAssignee: string) { await kaneo.assign({ scope, id, user, status, currentAssignee }); },
  };
}
export { factoryContract };
