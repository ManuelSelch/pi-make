import { basename } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { definePlugin, type PluginAgentSessions, type RemoteContractClient } from "@manuelselch/pi-sdk/plugins";
import { kaneoContract, kaneoFactoryContract } from "@manuelselch/pi-plugin-kaneo/host";
import { worktreesContract } from "@manuelselch/pi-plugin-worktrees/host";
import { Type } from "typebox";
import { factoryContract, type Board, type RepositorySettings, type RunScope, type Selection } from "../contract.js";
import { checkLocalPipeline, createCommands } from "./commands.js";
import { createLocalFactory, type LocalReport } from "./local-tools.js";
import { discoverTarget, homePaths, repositoryId as repoId, SetupFailure, trackerProjectKey, type HomeSetup, type RepositorySetup } from "./config.js";
import { createCoordinator } from "./coordinator.js";
import { openStore, reportSchema } from "./state.js";

export interface FactoryServices {
  getSessions(projectPaths: readonly string[]): Promise<Array<{ sessionId: string; status: "idle" | "running" | "blocked" }>>;
  getSession(id: string): Promise<{ projectPath: string; sessionPath?: string; status: "idle" | "running" | "blocked" }>;
  createSession(projectPath: string): Promise<string>;
  openSavedSession(sessionPath: string): Promise<string>;
  archiveSession(sessionPath: string, archived: boolean): Promise<void>;
  runSessionTurn(sessionId: string, message: string, signal?: AbortSignal, hidden?: boolean): Promise<void>;
  onSessionInput(handler: (id: string, input: { sessionPath?: string; isStreaming: boolean; text: string; record(text: string): void }) => Promise<boolean>): () => void;
  recordSessionNotice(sessionId: string, text: string): Promise<void>;
}
const empty = (status: Board["status"]): Board => ({ status, branch: "main", active: [], queue: [], recent: [] });
const missing = (kind: Exclude<Selection["kind"], "ready">): Selection => ({ kind, accounts: [] });
const setupFailure = (error: unknown): Selection => error instanceof SetupFailure
  ? { ...missing(error.kind), ...(error.branch ? { branch: error.branch } : {}) }
  : missing("unavailable");
type Kaneo = RemoteContractClient<typeof kaneoFactoryContract>;
function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: { message: string } }): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
const localTask = Type.String({ minLength: 1, description: "Exact Kaneo ticket (e.g. APP-42) or task ID in the current repository’s mapped project." });
type ActiveSetup = {
  loop: ReturnType<typeof createCoordinator>; matches: (path: string) => Promise<boolean>; wake(): void; stop(): void;
  ensureVerified(): Promise<boolean>; verificationFailed(): boolean; reloadQueue(): Promise<boolean>;
};

export function createFactoryPlugin(services: FactoryServices, agentDirectory?: string) {
  const active = new Map<string, ActiveSetup>();
  let local: ReturnType<typeof createLocalFactory> | undefined;
  const localWorkers = new Map<string, { id: string; lastReport?: { report: LocalReport; reportedAt: string } }>();
  const managing = (id: string) => [...active.values()].find(({ loop }) => loop.managesTurn(id))?.loop;
  const sessionTools = (pi: Pick<ExtensionAPI, "on" | "registerTool">, sessions: PluginAgentSessions) => {
    function orchestration(nativeId: string) {
      const id = sessions.viewSessionId(nativeId);
      if (!id || !local || sessions.signal.aborted) throw new Error("Factory orchestration is not available in this session.");
      if (managing(id) || [...localWorkers.values()].some(worker => worker.id === id))
        throw new Error("Use orchestration tools from the planning session, not a Factory worker.");
      return { id, tools: local };
    }
    const result = (details: object) => ({ content: [{ type: "text" as const, text: JSON.stringify(details) }], details });
    pi.registerTool({
      name: "factory_start", label: "Start task worktree",
      description: "Start an explicitly selected Kaneo task in a linked worktree and send its kickoff. Reuses an existing linked checkout without resending the prompt. Does not claim tracker status, push, or merge.",
      parameters: Type.Object({ task: localTask, base: Type.Optional(Type.String({ description: "Optional local base ref, e.g. refs/heads/main. Defaults to the Worktrees launcher’s local base." })) }),
      async execute(_call, value, _signal, _update, ctx) {
        const { id, tools } = orchestration(ctx.sessionManager.getSessionId());
        return result(await tools.start(id, value.task.trim(), value.base?.trim()));
      },
    });
    pi.registerTool({
      name: "factory_status", label: "Task worktree status",
      description: "Inspect a linked task worktree, its open sessions, last worker report, and latest local verification. An idle session does not mean work is ready for review.",
      parameters: Type.Object({ task: localTask }),
      async execute(_call, value, _signal, _update, ctx) {
        const { id, tools } = orchestration(ctx.sessionManager.getSessionId());
        return result(await tools.status(id, value.task.trim()));
      },
    });
    pi.registerTool({
      name: "factory_verify", label: "Verify task locally",
      description: "Run the full approved Pi pipeline in an idle, clean task worktree based on the primary checkout’s current local branch. Reports evidence for the exact commits checked. Does not fetch, push, merge, or run GitHub CI.",
      parameters: Type.Object({ task: localTask }),
      async execute(_call, value, signal, _update, ctx) {
        const { id, tools } = orchestration(ctx.sessionManager.getSessionId());
        return result(await tools.verify(id, value.task.trim(), signal ?? new AbortController().signal));
      },
    });
    pi.registerTool({
      name: "factory_report", label: "Report factory result",
      description: "For a Software Factory worker session. At the end of the turn, report ready, question or blocker. Include the complete question or blocker as detail.",
      parameters: Type.Object({ kind: Type.Union([Type.Literal("ready"), Type.Literal("question"), Type.Literal("blocker")]), detail: Type.Optional(Type.String()) }),
      async execute(_call, value, _signal, _update, ctx) {
        const id = sessions.viewSessionId(ctx.sessionManager.getSessionId());
        const report = reportSchema.parse(value);
        const worker = id && [...localWorkers.values()].find(worker => worker.id === id);
        if (worker) {
          worker.lastReport = { report, reportedAt: new Date().toISOString() };
          return result({ recorded: true, message: "Recorded for the orchestrator. No checks, merge, or push were triggered." });
        }
        if (!id || !await managing(id)?.report(id, report)) throw new Error("No running factory turn can accept this result.");
        return { content: [{ type: "text", text: report.kind === "ready" ? "Ready for integration and checks." : report.detail }], details: {} };
      },
    });
    pi.on("tool_call", (event, ctx) => {
      const id = sessions.viewSessionId(ctx.sessionManager.getSessionId());
      if (id && managing(id) && ["ask_user", "quiz", "pipeline_configure"].includes(event.toolName))
        return { block: true, reason: "Use factory_report with a question or blocker so the Factory can pause and release this worker." };
    });
  };
  const plugin = definePlugin({
    id: "software-factory", provides: [factoryContract], requires: [kaneoFactoryContract, kaneoContract, worktreesContract],
    host: async () => ({ async setup(context) {
      const paths = homePaths(agentDirectory);
      const kaneo = context.consume(kaneoFactoryContract);
      let saved: RepositorySetup[] = [];
      let failed = false;
      let loading = true;
      let configuring = false;
      let reconfiguring: string | undefined;
      const lifetime = new AbortController();
      const tasks = context.consume(kaneoContract);
      const worktrees = context.consume(worktreesContract);
      local = createLocalFactory({
        async resolve(sessionId, selection, includeDescription) {
          const board = unwrap(await tasks.tasks({ sessionId }));
          const match = board.tasks.find(task => task.id === selection || task.ticketId === selection.toUpperCase());
          if (!match) throw new Error("Task not found in this repository’s mapped Kaneo project.");
          const projectId = board.mapping.projectId;
          const { projectPath } = await services.getSession(sessionId);
          const { repositoryPath: repository } = unwrap(await worktrees["launch-context"]({ projectPath }));
          const checkout = unwrap(await tasks["worktree-link"]({ sessionId, projectId, taskId: match.id }));
          const description = includeDescription && !checkout ? unwrap(await tasks.detail({ sessionId, taskId: match.id })).description : "";
          return { task: { ...match, description }, repository, projectId, checkout };
        },
        async create(repository, branch, requestedBase) {
          lifetime.signal.throwIfAborted();
          const launch = unwrap(await worktrees["launch-context"]({ projectPath: repository }));
          const base = requestedBase ?? launch.defaultBase;
          if (!launch.local.includes(base)) throw new Error("Choose an existing local base ref, e.g. refs/heads/main.");
          const checkout = unwrap(await worktrees["add-checkout"]({ projectPath: repository, branch, base }));
          return { ...checkout, branch };
        },
        async save(sessionId, { projectId, task }, checkout) {
          return unwrap(await tasks["save-worktree-link"]({ sessionId, projectId, taskId: task.id, checkout }));
        },
        async kickoff(_source, path, prompt) {
          lifetime.signal.throwIfAborted();
          const id = await services.createSession(path);
          lifetime.signal.throwIfAborted();
          localWorkers.set(path, { id });
          void services.runSessionTurn(id, prompt, lifetime.signal).catch(() =>
            services.recordSessionNotice(id, "Factory could not finish the kickoff turn. Inspect this session before continuing."),
          ).catch(() => undefined);
          return id;
        },
        sessions: path => services.getSessions([path]),
        lastReport: path => localWorkers.get(path)?.lastReport,
        async assertManual({ repository, projectId, task }) {
          const id = repoId(repository);
          const configured = saved.find(setup => repoId(setup.target.repository) === id && setup.scope.projectId === projectId);
          if (!configured) return;
          const trackerTask = await kaneo.lookup({ scope: configured.scope, id: task.id });
          const run = active.get(id)?.loop.board().active.some(run => run.id === task.id);
          if (run || trackerTask.assigneeId === configured.account) throw new Error("This task belongs to the automatic Factory. Use its run controls instead.");
        },
        async check(path, signal) {
          return checkLocalPipeline(path, await paths.pipelineModule(), AbortSignal.any([signal, lifetime.signal]));
        },
      });
      context.onCleanup(() => { lifetime.abort(); local = undefined; localWorkers.clear(); for (const current of active.values()) current.stop(); active.clear(); });
      context.onCleanup(services.onSessionInput(async (id, input) => {
        if (context.signal.aborted) return false;
        for (const current of active.values()) {
          if (await current.loop.answer(id, input.sessionPath, input.text, input.record)) {
            current.wake();
            return true;
          }
          if (!input.isStreaming && current.loop.managesTurn(id)) throw new Error("Factory is transitioning between steps. Wait until the turn starts before steering.");
        }
        return false;
      }));

      async function start(setup: RepositorySetup) {
        const id = repoId(setup.target.repository);
        const { config, binding } = await paths.runtime(setup);
        const store = await openStore(config.stateFile, binding);
        if (context.signal.aborted) throw new Error("Factory stopped.");
        const controller = new AbortController();
        const commands = createCommands(config, controller.signal);
        const tracker = trackerFor(kaneo, setup.scope);
        let verified = false;
        let verificationFailed = false;
        let verifying: Promise<void> | undefined;
        let reload: Promise<boolean> | undefined;
        const loop = createCoordinator({
          ...store, ...commands, tracker, stopped: () => context.signal.aborted || controller.signal.aborted,
          describe() { return { ...config.statuses, branch: config.branch, factory: config.factoryAssigneeId, reviewer: config.reviewerId, retries: config.repairLimit, ciTimeoutMs: config.ciTimeoutMs, workerLimit: config.workerLimit }; },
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
          archiveSession: path => services.archiveSession(path, true),
          async replyNotice(run, message) {
            const live = run.sessionId && await services.getSession(run.sessionId).catch(() => undefined);
            const id = live ? run.sessionId : run.sessionPath && await services.openSavedSession(run.sessionPath);
            if (id) await services.recordSessionNotice(id, message);
          },
          async prompt(id, message, cancellation, hidden) {
            try { await services.runSessionTurn(id, message, AbortSignal.any([controller.signal, cancellation]), hidden); }
            finally {
              const session = await services.getSession(id).catch(() => undefined);
              const run = store.runs.find(item => item.sessionId === id);
              if (!controller.signal.aborted && run && session?.sessionPath) { run.sessionPath = session.sessionPath; await store.save(); }
            }
          },
        });
        const live = () => reconfiguring !== id && !controller.signal.aborted && !context.signal.aborted;
        async function verify() {
          try {
            const current = await kaneo.setup({ projectPath: config.repository });
            verified = !!current && sameScope(current.scope, setup.scope) && current.reviewerId === setup.reviewerId &&
              current.accounts.some(account => account.id === setup.account) && JSON.stringify(current.statuses) === JSON.stringify(setup.statuses);
          } catch { verified = false; }
          verificationFailed = !verified;
        }
        async function ensureVerified() {
          if (!live()) return false;
          if (!verified) {
            verifying ??= verify().finally(() => { verifying = undefined; });
            await verifying;
          }
          return verified && live();
        }
        async function tick() {
          if (loop.needsTick() && await ensureVerified()) await loop.tick();
        }
        const timer = setInterval(() => { void tick(); }, config.pollMs);
        timer.unref();
        return {
          loop, matches: commands.inRepository, ensureVerified, verificationFailed: () => verificationFailed,
          wake: () => { if (verified && live()) loop.wakeReplies(); },
          reloadQueue: () => reload ??= (async () => await ensureVerified() && await loop.reloadQueue())()
            .finally(() => { reload = undefined; }),
          stop: () => { controller.abort(); clearInterval(timer); },
        };
      }
      async function sessionScope(projectPath: string) {
        for (const [id, current] of active) {
          if (await current.matches(projectPath) && current === active.get(id)) return current;
        }
      }
      async function scope(input: RunScope) {
        if ("repositoryId" in input) return active.get(input.repositoryId);
        return sessionScope((await services.getSession(input.sessionId)).projectPath);
      }
      function boardFor(current?: ActiveSetup): Board {
        if (!current) return empty("unavailable");
        const board = current.loop.board();
        return current.verificationFailed() ? { ...board, status: "unavailable" } : board;
      }
      const selection = (setup: Awaited<ReturnType<Kaneo["setup"]>>, target: HomeSetup["target"], account?: string): Selection => setup ? {
        kind: "ready", repository: target.githubRepository, project: setup.project, branch: target.branch, accounts: setup.accounts,
        ...(account ? { account } : {}),
      } : missing("needs-mapping");

      const configured = (id: string) => saved.find(entry => repoId(entry.target.repository) === id);
      async function mappedSetup(id: string) {
        try {
          const projectPath = configured(id)?.target.repository ?? (await kaneo.repositories({})).find(entry => repoId(entry.projectPath) === id)?.projectPath;
          const mapped = projectPath && await kaneo.setup({ projectPath });
          return projectPath && mapped ? { projectPath, mapped } : undefined;
        } catch { throw new SetupFailure("kaneo-unavailable", "Could not verify the Kaneo mapping."); }
      }
      function conflicts(target: HomeSetup["target"], scope: HomeSetup["scope"], existing?: HomeSetup) {
        return saved.some(entry => entry !== existing && (entry.scope.repository === scope.repository ||
          entry.target.githubRepository.toLowerCase() === target.githubRepository.toLowerCase() || trackerProjectKey(entry.scope) === trackerProjectKey(scope)
        ));
      }

      context.provide(factoryContract, {
        async board({ sessionId }): Promise<Board> {
          if (!saved.length) return empty(failed || loading ? "unavailable" : "unconfigured");
          const current = await scope({ sessionId });
          return current ? boardFor(current) : empty("other-repo");
        },
        async "session-run"({ sessionId }) {
          if (!active.size) return null;
          const session = await services.getSession(sessionId);
          const current = await sessionScope(session.projectPath);
          const board = boardFor(current);
          const run = board.active.find(item => item.sessionId === sessionId)
            ?? board.active.find(item => session.sessionPath && item.sessionPath === session.sessionPath);
          return run ? { run, status: board.status } : null;
        },
        async "home-board"() {
          return { status: failed || loading ? "unavailable" as const : "ready" as const, repositories: saved.map(setup => {
            const id = repoId(setup.target.repository);
            return { repositoryId: id, repository: setup.target.githubRepository, board: { ...boardFor(active.get(id)), branch: setup.target.branch } };
          }) };
        },
        async "repository-settings"(): Promise<RepositorySettings> {
          if (failed || loading) return { status: "unavailable", mappingsAvailable: false, configured: [], mapped: [] };
          const mappings = await kaneo.repositories({}).catch(() => undefined);
          const available = mappings?.filter(({ projectPath }) => !configured(repoId(projectPath))) ?? [];
          return {
            status: "ready", mappingsAvailable: !!mappings,
            configured: saved.map(setup => {
              const id = repoId(setup.target.repository);
              const current = active.get(id);
              return { repositoryId: id, repository: setup.target.githubRepository, branch: setup.target.branch,
                project: setup.labels?.project ?? setup.scope.projectId, account: setup.labels?.account ?? setup.account,
                state: !current ? "unavailable" : !current.loop.canReconfigure() || reconfiguring === id ? "busy" : "idle" };
            }),
            mapped: available.map(({ projectPath }) => ({ repositoryId: repoId(projectPath), label: available.some(other => other.projectPath !== projectPath && basename(other.projectPath) === basename(projectPath)) ? projectPath : basename(projectPath) })),
          };
        },
        async settings({ repositoryId }) {
          try {
            const setup = await mappedSetup(repositoryId);
            if (!setup) return missing("needs-mapping");
            const { projectPath, mapped } = setup;
            const existing = configured(repositoryId);
            const match = existing && sameScope(existing.scope, mapped.scope) ? existing : undefined;
            const current = active.get(repositoryId);
            if (current && !current.loop.canReconfigure()) return missing("in-use");
            const target = match?.target ?? await discoverTarget(projectPath);
            if (target.repository !== projectPath) return missing("invalid-checkout");
            if (conflicts(target, mapped.scope, existing)) return missing("conflict");
            return selection(mapped, target, match?.reviewerId === mapped.reviewerId && current ? match.account : undefined);
          } catch (error) { return setupFailure(error); }
        },
        async configure({ repositoryId, account }) {
          if (configuring || loading) return missing("in-use");
          if (failed) return missing("unavailable");
          configuring = true;
          reconfiguring = repositoryId;
          try {
            const current = active.get(repositoryId);
            if (current && !current.loop.canReconfigure()) return missing("in-use");
            const mapping = await mappedSetup(repositoryId);
            if (!mapping) return missing("needs-mapping");
            const { projectPath, mapped } = mapping;
            const member = mapped.accounts.find(entry => entry.id === account);
            if (!member) return missing("account-unavailable");
            const existing = configured(repositoryId);
            if (existing && sameScope(existing.scope, mapped.scope) && existing.account === account && existing.reviewerId === mapped.reviewerId &&
              JSON.stringify(existing.statuses) === JSON.stringify(mapped.statuses) && current) return selection(mapped, existing.target, account);
            const target = await discoverTarget(projectPath);
            if (target.repository !== projectPath) return missing("invalid-checkout");
            if (conflicts(target, mapped.scope, existing)) return missing("conflict");
            const setup: RepositorySetup = {
              target, scope: mapped.scope, account,
              reviewerId: mapped.reviewerId, statuses: mapped.statuses, workerLimit: existing?.workerLimit,
              labels: { project: mapped.project, account: member.name },
            };
            const replacement = await start(setup);
            const registry = existing ? saved.map(entry => entry === existing ? setup : entry) : [...saved, setup];
            try { await paths.save(registry); }
            catch { replacement.stop(); return missing("save-failed"); }
            if (context.signal.aborted) { replacement.stop(); return missing("unavailable"); }
            current?.stop(); active.set(repositoryId, replacement); saved = registry;
            return selection(mapped, target, account);
          } catch (error) { return setupFailure(error); }
          finally { configuring = false; reconfiguring = undefined; }
        },
        async "remove-repository"({ repositoryId }) {
          if (configuring || loading) return "in-use";
          if (failed || !configured(repositoryId)) return "unavailable";
          const current = active.get(repositoryId);
          if (!current) return "unavailable";
          if (!current.loop.canReconfigure()) return "in-use";
          configuring = true;
          reconfiguring = repositoryId;
          try {
            const registry = saved.filter(entry => repoId(entry.target.repository) !== repositoryId);
            await paths.save(registry);
            current.stop(); active.delete(repositoryId); saved = registry;
            return "removed";
          } catch { return "unavailable"; }
          finally { configuring = false; reconfiguring = undefined; }
        },
        async "reload-queue"({ repositoryId }) {
          return await active.get(repositoryId)?.reloadQueue() ?? false;
        },
        async "retry-checks"({ id, ...input }) {
          const current = await scope(input);
          return current && await current.ensureVerified() ? current.loop.retryChecks(id).catch(() => false) : false;
        },
        async "pause-run"({ id, paused, ...input }) {
          return await (await scope(input))?.loop.pauseRun(id, paused).catch(() => false) ?? false;
        },
        async "recheck-ci"({ id, ...input }) {
          const current = await scope(input);
          return current && await current.ensureVerified() ? current.loop.recheckCi(id).catch(() => false) : false;
        },
        async "cancel-run"({ id, ...input }) {
          return await (await scope(input))?.loop.cancelRun(id).catch(() => false) ?? false;
        },
        async "remove-run"({ id, ...input }) {
          return await (await scope(input))?.loop.removeRun(id).catch(() => false) ?? false;
        },
        async "restart-run"({ id, ...input }) {
          const current = await scope(input);
          return current && await current.ensureVerified() ? current.loop.restartRun(id).catch(() => false) : false;
        },
        async approve({ id, revision, ...input }) {
          const current = await scope(input);
          return current && await current.ensureVerified() ? current.loop.decide(id, revision).catch(() => false) : false;
        },
      });
      try {
        saved = await paths.read();
        await Promise.all(saved.map(async setup => {
          try {
            const current = await start(setup);
            if (context.signal.aborted) current.stop();
            else active.set(repoId(setup.target.repository), current);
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
