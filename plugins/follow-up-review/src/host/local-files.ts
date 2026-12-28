import { execFile } from "node:child_process";
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve, sep } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

function expandHome(path: string) {
  return path === "~" ? homedir() : path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
}

// Match Token Usage Activity's saved-session roots; usage sidecars are not transcripts.
async function sessionRoots(agentDir: string) {
  const roots = [join(agentDir, "sessions")];
  if (process.env.PI_CODING_AGENT_SESSION_DIR) roots.push(expandHome(process.env.PI_CODING_AGENT_SESSION_DIR));
  try {
    const settings = JSON.parse(await readFile(join(agentDir, "settings.json"), "utf8")) as { subagents?: { defaultSessionDir?: unknown } } | null;
    if (typeof settings?.subagents?.defaultSessionDir === "string" && settings.subagents.defaultSessionDir) roots.push(expandHome(settings.subagents.defaultSessionDir));
  } catch { /* Optional configuration may not exist. */ }
  roots.push(...(process.env.PI_STATS_SESSION_DIRS ?? "").split(delimiter).filter(Boolean).map(expandHome));
  return Promise.all(roots.map(path => realpath(path).catch(() => undefined)));
}

export async function discoverSessions(agentDir: string): Promise<string[]> {
  const pending = (await sessionRoots(agentDir)).filter(path => path !== undefined);
  const visited = new Set<string>();
  const files: string[] = [];
  for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
    if (visited.has(path)) continue;
    visited.add(path);
    const children = await readdir(path, { withFileTypes: true }).catch(() => []);
    for (const entry of children) {
      if (entry.isDirectory() && entry.name !== "subagent-artifacts") pending.push(join(path, entry.name));
      if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(join(path, entry.name));
    }
  }
  return files.sort();
}

export async function mapLocal<T, R>(items: readonly T[], transform: (item: T) => Promise<R>): Promise<R[]> {
  const result = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      result[index] = await transform(items[index]!);
    }
  }));
  return result;
}

export interface Checkout { project: string; worktree: string }
const unknown = "unknown";
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));

async function checkout(cwd: string): Promise<Checkout | null> {
  if (!cwd) return null;
  try {
    const directory = await realpath(cwd);
    if (!(await stat(directory)).isDirectory()) return null;
    const { stdout } = await exec("git", ["-C", directory, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { timeout: 1_500, env: gitEnv });
    const [top, common] = stdout.trimEnd().split("\n");
    if (!top || !common) return null;
    const project = basename(common) === ".git" ? dirname(common) : common;
    return { project: await realpath(project).catch(() => project), worktree: await realpath(top).catch(() => top) };
  } catch { return null; }
}

function historical(cwd: string) {
  if (!cwd) return { project: unknown, worktree: unknown };
  const path = resolve(cwd);
  const parts = path.split(sep);
  const index = parts.lastIndexOf(".worktrees");
  if (index < 0 || !parts[index + 1]) return { project: path, worktree: path };
  const project = parts.slice(0, index + 2).join(sep);
  return { project, worktree: parts.slice(0, index + 3).join(sep) };
}

function siblingLayout(cwd: string) {
  const parts = resolve(cwd).split(sep);
  const index = parts.findLastIndex((part, i) => part.endsWith("-worktrees") && part.length > "-worktrees".length && !!parts[i + 1]);
  if (index < 0) return undefined;
  return { candidate: join(parts.slice(0, index).join(sep) || sep, parts[index]!.slice(0, -"-worktrees".length)), worktree: parts.slice(0, index + 2).join(sep) };
}

export function createCheckoutLookup() {
  let known = new Map<string, Checkout | null>();
  return async (cwds: string[], refresh: boolean): Promise<Map<string, Checkout>> => {
    const distinct = [...new Set(cwds)];
    const fresh = await mapLocal(distinct, async cwd => [cwd, !refresh && known.has(cwd) ? known.get(cwd)! : await checkout(cwd)] as const);
    known = new Map(fresh);
    const byName = new Map<string, string | null>();
    for (const project of new Set(fresh.flatMap(([, value]) => value ? [value.project] : []))) {
      const name = basename(project);
      byName.set(name, byName.has(name) ? null : project);
    }
    // A retired <repo>-worktrees/<branch> belongs to the exact sibling repo, not any repo sharing a basename.
    const roots = new Map<string, Promise<string | null>>();
    const linked = await mapLocal(fresh, async ([cwd, value]) => {
      if (value) return undefined;
      const layout = cwd && siblingLayout(cwd);
      if (!layout || await stat(layout.worktree).catch(() => undefined)) return undefined;
      let verified = roots.get(layout.candidate);
      if (!verified) {
        verified = (async () => {
          const real = await realpath(layout.candidate).catch(() => null);
          const git = real && await checkout(real);
          return git && git.project === real && git.worktree === real ? real : null;
        })();
        roots.set(layout.candidate, verified);
      }
      const project = await verified;
      return project ? { project, worktree: layout.worktree } : undefined;
    });
    return new Map(fresh.map(([cwd, value], index) => {
      const retired = linked[index];
      if (retired) return [cwd, retired];
      if (value) return [cwd, value];
      const fallback = historical(cwd);
      // Like Activity, merge retired managed worktrees only when the name is unambiguous.
      const managed = basename(dirname(fallback.project)) === ".worktrees";
      return [cwd, { ...fallback, project: (managed && byName.get(basename(fallback.project))) || fallback.project }];
    }));
  };
}