import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { suggestedWorktreeName, taskWorktreePrompt, type KaneoWorktree } from "@manuelselch/pi-plugin-kaneo/host";
import type { checkLocalPipeline } from "./commands.js";
import type { reportSchema } from "./state.js";
import type { z } from "zod";

const exec = promisify(execFile);
const git = async (cwd: string, ...args: string[]) => (await exec("git", args, { cwd, timeout: 15_000 })).stdout.trim();
type Task = { id: string; ticketId: string; title: string; description: string };
type Scope = { task: Task; repository: string; projectId: string; checkout: KaneoWorktree | null };
export type LocalReport = z.infer<typeof reportSchema>;
type Sessions = Array<{ sessionId: string; status: "idle" | "running" | "blocked" }>;
interface Ports {
  resolve(source: string, task: string, includeDescription?: boolean): Promise<Scope>;
  create(repository: string, branch: string, base?: string): Promise<KaneoWorktree>;
  save(source: string, scope: Scope, checkout: KaneoWorktree): Promise<KaneoWorktree>;
  kickoff(source: string, path: string, prompt: string): Promise<string>;
  sessions(path: string): Promise<Sessions>;
  lastReport?(path: string): { report: LocalReport; reportedAt: string } | undefined;
  assertManual(scope: Scope): Promise<void>;
  check(path: string, signal: AbortSignal): Promise<Omit<Awaited<ReturnType<typeof checkLocalPipeline>>, "changed"> & { changed?: boolean }>;
}

const currentBranch = async (path: string) => (await git(path, "symbolic-ref", "--quiet", "HEAD").catch(() => {
  throw new Error(`Verification requires a local branch checked out in ${path}.`);
})).replace(/^refs\/heads\//, "");

async function snapshot(repository: string, checkout: KaneoWorktree) {
  const [head, sourceBranch, base, targetBranch, dirty] = await Promise.all([
    git(checkout.projectPath, "rev-parse", "HEAD"), currentBranch(checkout.projectPath),
    git(repository, "rev-parse", "HEAD"), currentBranch(repository),
    git(checkout.projectPath, "status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"),
  ]);
  if (sourceBranch !== checkout.branch) throw new Error("The linked worktree is no longer on its task branch.");
  return { head, base, targetBranch, clean: !dirty };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;
const same = (a: Snapshot, b?: Snapshot) => b?.clean && a.head === b.head && a.base === b.base && a.targetBranch === b.targetBranch;
type Evidence = Snapshot & Awaited<ReturnType<Ports["check"]>> & { path: string; invalidated: boolean };

export function createLocalFactory(ports: Ports) {
  const starts = new Map<string, Promise<{ checkout: KaneoWorktree; sessionId?: string; started: boolean }>>();
  const checking = new Set<string>();
  const checks = new Map<string, Evidence>();
  const keyOf = ({ repository, projectId, task }: Scope) => JSON.stringify([repository, projectId, task.id]);
  const info = ({ task }: Scope) => ({ taskId: task.id, ticket: task.ticketId, title: task.title });

  async function status(source: string, task: string) {
    const scope = await ports.resolve(source, task);
    const { checkout } = scope;
    if (!checkout) return { ...info(scope), checkout, sessions: [], verification: { state: "not-run" } };
    const key = keyOf(scope);
    const currentTask = { ...info(scope), checkout, sessions: await ports.sessions(checkout.projectPath), lastReport: ports.lastReport?.(checkout.projectPath) };
    const evidence = checks.get(key);
    if (checking.has(key)) return { ...currentTask, verification: { state: "checking" } };
    if (evidence?.path !== checkout.projectPath) return { ...currentTask, verification: { state: "not-run" } };
    const current = await snapshot(scope.repository, checkout).catch(() => undefined);
    const state = evidence.invalidated || !same(evidence, current) ? "stale" : evidence.ok ? "passed" : "failed";
    const { head, base, targetBranch, suites, failures } = evidence;
    return { ...currentTask, verification: { state, head, base, targetBranch, suites, failures } };
  }

  return {
    async start(source: string, task: string, base?: string) {
      const scope = await ports.resolve(source, task);
      const key = keyOf(scope);
      const pending = starts.get(key);
      if (pending) return { ...info(scope), ...await pending, started: false };
      if (scope.checkout) return { ...info(scope), checkout: scope.checkout, sessions: await ports.sessions(scope.checkout.projectPath), started: false };
      const launching = (async () => {
        // Refresh after acquiring the per-task slot; a previous launch may have just saved a link.
        const current = await ports.resolve(source, scope.task.id, true);
        if (keyOf(current) !== key) throw new Error("The repository's task mapping changed. Retry from the current project.");
        if (current.checkout) return { checkout: current.checkout, sessionId: undefined, started: false as const };
        await ports.assertManual(current);
        const created = await ports.create(current.repository, suggestedWorktreeName(current.task.ticketId, current.task.title), base);
        const checkout = await ports.save(source, current, created).catch(error => {
          throw new Error(`Created ${created.branch} at ${created.projectPath}, but could not link it: ${error instanceof Error ? error.message : String(error)}`);
        });
        checks.delete(key);
        const sessionId = await ports.kickoff(source, checkout.projectPath,
          `${taskWorktreePrompt(current.task)}\n\nWork in this checkout only. Use factory_report when ready for review, or to report a question or blocker. Do not push or merge; the orchestrator handles integration.`).catch(error => {
          throw new Error(`Linked ${checkout.branch} at ${checkout.projectPath}, but could not start its session: ${error instanceof Error ? error.message : String(error)}. Open it from Tasks to continue.`);
        });
        return { checkout, sessionId, started: true as const };
      })();
      starts.set(key, launching);
      try { return { ...info(scope), ...await launching }; }
      finally { starts.delete(key); }
    },
    status,
    async verify(source: string, task: string, signal: AbortSignal) {
      const scope = await ports.resolve(source, task);
      const { checkout } = scope;
      if (!checkout) throw new Error("No linked task worktree. Start the task first.");
      const key = keyOf(scope);
      if (starts.has(key) || checking.has(key)) throw new Error("This task already has an operation in progress.");
      checking.add(key);
      try {
        await ports.assertManual(scope);
        if ((await ports.sessions(checkout.projectPath)).some(session => session.status !== "idle")) throw new Error("The task worktree has a busy session. Wait until it is idle.");
        const before = await snapshot(scope.repository, checkout);
        if (!before.clean) throw new Error("Commit the task changes first. Verification requires a clean worktree.");
        if (before.head === before.base) throw new Error("There are no task commits to verify.");
        const basedOnTarget = await git(checkout.projectPath, "merge-base", "--is-ancestor", before.base, before.head).then(() => true, error => {
          if ((error as { code?: number }).code === 1) return false;
          throw error;
        });
        if (!basedOnTarget) throw new Error(`Update the task branch from the current local target branch (${before.targetBranch}) before verifying.`);
        if (await git(checkout.projectPath, "diff", "--name-only", before.base, before.head, "--", ".pi/pipeline.yaml"))
          throw new Error("The task changes .pi/pipeline.yaml. Review and verify that pipeline change separately.");
        checks.delete(key);
        const result = await ports.check(checkout.projectPath, signal);
        signal.throwIfAborted();
        checks.set(key, { ...before, ...result, path: checkout.projectPath, invalidated: !!result.changed });
      } finally { checking.delete(key); }
      return status(source, scope.task.id);
    },
  };
}
