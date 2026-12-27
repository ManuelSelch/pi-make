import { basename } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { definePlugin, type PluginAgentSessions, type RemoteContractClient } from "@manuelselch/pi-sdk/plugins";
import { kaneoFactoryContract } from "@manuelselch/pi-plugin-kaneo/host";
import { Type } from "typebox";
import { factoryContract, type Board, type RunScope, type Selection } from "../contract.js";
import { createCommands } from "./commands.js";
import { discoverTarget, homePaths, repositoryId, trackerProjectKey, type HomeSetup } from "./config.js";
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
  const active = new Map<string, ActiveSetup>();
  const managing = (id: string) => [...active.values()].find(({ loop }) => loop.managesTurn(id))?.loop;
  const sessionTools = (pi: Pick<ExtensionAPI, "on" | "registerTool">, sessions: PluginAgentSessions) => {
    pi.registerTool({
      name: "factory_report", label: "Report factory result",
      description: "For a managed Software Factory session only. At the end of the turn, report ready, question or blocker. Include the complete question or blocker as detail.",
      parameters: Type.Object({ kind: Type.Union([Type.Literal("ready"), Type.Literal("question"), Type.Literal("blocker")]), detail: Type.Optional(Type.String()) }),
      async execute(_call, value, _signal, _update, ctx) {
        const id = sessions.viewSessionId(ctx.sessionManager.getSessionId());
        const report = reportSchema.parse(value);
        if (!id || !await managing(id)?.report(id, report)) throw new Error("No running factory turn can accept this result.");
        return { content: [{ type: "text", text: report.kind === "ready" ? "Ready for integration and checks." : report.detail }], details: {} };
      },
    });
    pi.on("tool_call", (event, ctx) => {
      const id = sessions.viewSessionId(ctx.sessionManager.getSessionId());
      if (id && managing(id) && ["ask_user", "quiz", "pipeline_configure"].includes(event.toolName))
        return { block: true, reason: "Use factory_report with a question or blocker so the Factory can pause and release this worker." };
    });
    pi.on("input", async (event, ctx) => {
      if (!active.size || sessions.signal.aborted || event.source === "extension" || event.images?.length || event.text.startsWith("/") || event.text.startsWith("!")) return;
      const id = sessions.viewSessionId(ctx.sessionManager.getSessionId());
      if (!id) return;
      const path = ctx.sessionManager.getSessionFile();
      for (const { loop } of active.values()) {
        if (path) await loop.bindBlockedSession(path, id);
        if (await loop.answer(id, event.text)) return { action: "handled" };
      }
    });
  };
  const plugin = definePlugin({
    id: "software-factory", provides: [factoryContract], requires: [kaneoFactoryContract],
    host: async () => ({ async setup(context) {
      const paths = homePaths(agentDirectory);
      const kaneo = context.consume(kaneoFactoryContract);
      let saved: HomeSetup[] = [];
      let failed = false;
      let loading = true;
      let configuring = false;
      let reconfiguring: string | undefined;
      context.onCleanup(() => { for (const current of active.values()) current.stop(); active.clear(); });

      async function start(setup: HomeSetup) {
        const id = repositoryId(setup);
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
          if (reconfiguring === id || controller.signal.aborted || context.signal.aborted) return;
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
        return { loop, matches: commands.inRepository, verified: () => verified && reconfiguring !== id && !controller.signal.aborted, stop: () => { controller.abort(); clearInterval(timer); } };
      }
      async function scope(input: RunScope) {
        if ("repositoryId" in input) return active.get(input.repositoryId);
        const session = await services.getSession(input.sessionId);
        for (const [id, current] of active) {
          if (await current.matches(session.projectPath) && current === active.get(id)) return current;
        }
      }
      function boardFor(current?: ActiveSetup): Board {
        if (!current) return empty("unavailable");
        const board = current.loop.board();
        return current.verified() ? board : { ...board, status: "unavailable" };
      }
      const selection = (setup: Awaited<ReturnType<Kaneo["setup"]>>, target: HomeSetup["target"], account?: string): Selection => setup ? {
        kind: "ready", repository: basename(target.repository), project: setup.project, branch: target.branch, accounts: setup.accounts,
        ...(account ? { account } : {}),
      } : missing("needs-mapping");

      function conflicts(target: HomeSetup["target"], scope: HomeSetup["scope"], existing?: HomeSetup) {
        return target.repository !== scope.repository || saved.some(entry => entry !== existing && (
          entry.target.githubRepository === target.githubRepository || trackerProjectKey(entry.scope) === trackerProjectKey(scope)
        ));
      }

      context.provide(factoryContract, {
        async board({ sessionId }): Promise<Board> {
          if (!saved.length) return empty(failed || loading ? "unavailable" : "unconfigured");
          const current = await scope({ sessionId });
          return current ? boardFor(current) : empty("other-repo");
        },
        async "home-board"() {
          return { status: failed || loading ? "unavailable" as const : "ready" as const, repositories: saved.map(setup => {
            const id = repositoryId(setup);
            return { repositoryId: id, repository: setup.target.githubRepository, board: { ...boardFor(active.get(id)), branch: setup.target.branch } };
          }) };
        },
        async settings({ sessionId }) {
          try {
            const session = await services.getSession(sessionId);
            const mapped = await kaneo.setup({ projectPath: session.projectPath });
            if (!mapped) return missing("needs-mapping");
            const existing = saved.find(setup => setup.scope.repository === mapped.scope.repository);
            const match = existing && sameScope(existing.scope, mapped.scope) ? existing : undefined;
            const current = existing && active.get(repositoryId(existing));
            if (!match && current && !current.loop.canReconfigure()) return missing("in-use");
            const target = match?.target ?? await discoverTarget(session.projectPath);
            if (conflicts(target, mapped.scope, existing)) return missing("conflict");
            return selection(mapped, target, match?.reviewerId === mapped.reviewerId && current ? match.account : undefined);
          } catch { return missing("unavailable"); }
        },
        async configure({ sessionId, account }) {
          if (configuring || loading) return missing("in-use");
          if (failed) return missing("unavailable");
          configuring = true;
          try {
            const session = await services.getSession(sessionId);
            const mapped = await kaneo.setup({ projectPath: session.projectPath });
            if (!mapped) return missing("needs-mapping");
            if (!mapped.accounts.some(entry => entry.id === account)) return missing("unavailable");
            const existing = saved.find(setup => setup.scope.repository === mapped.scope.repository);
            const current = existing && active.get(repositoryId(existing));
            if (existing && sameScope(existing.scope, mapped.scope) && existing.account === account && existing.reviewerId === mapped.reviewerId &&
              JSON.stringify(existing.statuses) === JSON.stringify(mapped.statuses) && current) return selection(mapped, existing.target, account);
            reconfiguring = existing && repositoryId(existing);
            if (current && !current.loop.canReconfigure()) return missing("in-use");
            const target = await discoverTarget(session.projectPath);
            if (conflicts(target, mapped.scope, existing)) return missing("conflict");
            const setup: HomeSetup = { target, scope: mapped.scope, account, reviewerId: mapped.reviewerId, statuses: mapped.statuses };
            const replacement = await start(setup);
            const registry = [...saved.filter(entry => entry !== existing), setup];
            try { await paths.save(registry); }
            catch (error) { replacement.stop(); throw error; }
            if (context.signal.aborted) { replacement.stop(); return missing("unavailable"); }
            current?.stop(); active.set(repositoryId(setup), replacement); saved = registry;
            return selection(mapped, target, account);
          } catch { return missing("unavailable"); }
          finally { configuring = false; reconfiguring = undefined; }
        },
        async "retry-checks"({ id, ...input }) {
          const current = await scope(input);
          return current?.verified() ? current.loop.retryChecks(id).catch(() => false) : false;
        },
        async review({ id, ...input }) {
          const current = await scope(input);
          return current?.verified() ? current.loop.review(id).catch(() => null) : null;
        },
        async approve({ id, revision, ...input }) {
          const current = await scope(input);
          return current?.verified() ? current.loop.decide(id, revision).catch(() => false) : false;
        },
        async "request-changes"({ id, revision, feedback, ...input }) {
          const current = await scope(input);
          return current?.verified() ? current.loop.decide(id, revision, feedback).catch(() => false) : false;
        },
      });
      try {
        saved = await paths.read();
        await Promise.all(saved.map(async setup => {
          try {
            const current = await start(setup);
            if (context.signal.aborted) current.stop();
            else active.set(repositoryId(setup), current);
          }
          catch { /* The saved repository remains visible as unavailable. */ }
        }));
      } catch { failed = true; }
      finally { loading = false; }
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
