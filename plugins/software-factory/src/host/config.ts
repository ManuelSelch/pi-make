import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { parse } from "yaml";
import type { Selection } from "../contract.js";
import { writePrivateJson } from "./state.js";

export class SetupFailure extends Error {
  constructor(readonly kind: Exclude<Selection["kind"], "ready">, message: string, readonly branch?: string) {
    super(message);
  }
}

const exec = promisify(execFile);
const absolute = z.string().refine(isAbsolute);
const scope = z.object({ instance: z.string(), repository: absolute, workspaceId: z.string().min(1), projectId: z.string().min(1) });
const targetSchema = z.object({
  repository: absolute, branch: z.string().regex(/^[\w][\w./-]*$/), githubRepository: z.string().regex(/^[\w.-]+\/[\w.-]+$/), ciWorkflow: z.string().min(1),
});
export const homeSetupSchema = z.object({
  target: targetSchema, scope, account: z.string().min(1), reviewerId: z.string().min(1),
  statuses: z.object({ todo: z.string(), progress: z.string(), review: z.string(), done: z.string() }),
});
export type HomeSetup = z.infer<typeof homeSetupSchema>;
export const defaultWorkerLimit = 5;
const repositorySetup = homeSetupSchema.extend({
  labels: z.object({ project: z.string(), account: z.string() }).optional(),
  workerLimit: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
});
export type RepositorySetup = z.infer<typeof repositorySetup>;
export const trackerProjectKey = ({ instance, workspaceId, projectId }: HomeSetup["scope"]) => JSON.stringify([instance, workspaceId, projectId]);
const registrySchema = z.array(repositorySetup).refine(setups => {
  const unique = (keys: string[]) => new Set(keys).size === setups.length;
  return unique(setups.map(setup => setup.target.repository)) && unique(setups.map(setup => setup.scope.repository)) &&
    unique(setups.map(setup => setup.target.githubRepository.toLowerCase())) &&
    unique(setups.map(({ scope }) => trackerProjectKey(scope)));
}, "Factory needs distinct repositories, GitHub targets and Kaneo projects.");
export type Config = z.infer<typeof targetSchema> & {
  stateFile: string; worktrees: string; previousWorktrees: string; pipelineModule: string; remote: string; kaneoProjectId: string;
  factoryAssigneeId: string; reviewerId: string; statuses: HomeSetup["statuses"];
  pollMs: number; repairLimit: number; ciTimeoutMs: number; workerLimit: number;
};

const git = async (path: string, ...args: string[]) => (await exec("git", args, {
  cwd: path, timeout: 15_000, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
})).stdout.trim();
const digest = (value: string) => createHash("sha256").update(value).digest("hex");

export function canonicalGitHubRemote(url: string) {
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url);
  return match?.[1]?.toLowerCase();
}

export function selectCiWorkflow(files: { path: string; source: string }[], branch: string) {
  const matches = (name: string) => name === branch || name === "**" || (name === "software-factory/**" && branch.startsWith("software-factory/"));
  const triggers = (value: unknown) => {
    if (value === "push" || Array.isArray(value) && value.includes("push")) return true;
    if (!value || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, "push")) return false;
    const push = (value as Record<string, unknown>).push;
    if (push === null) return true;
    const filters = z.object({
      branches: z.array(z.string()).optional(), "branches-ignore": z.array(z.string()).optional(),
      tags: z.array(z.string()).optional(), "tags-ignore": z.array(z.string()).optional(),
      paths: z.array(z.string()).optional(), "paths-ignore": z.array(z.string()).optional(),
    }).parse(push);
    if (!filters.branches && !filters["branches-ignore"] && (filters.tags || filters["tags-ignore"])) return false;
    for (const list of [filters.branches, filters["branches-ignore"]]) {
      if (list?.some(pattern => pattern !== "**" && pattern !== "software-factory/**" && /[?!*+\[\]\\]/.test(pattern)))
        throw new SetupFailure("unsupported-workflow", "Push CI branch patterns are ambiguous.", branch);
    }
    if (filters.branches && !filters.branches.some(matches)) return false;
    if (filters["branches-ignore"]?.some(matches)) return false;
    if (filters.paths || filters["paths-ignore"]) throw new SetupFailure("unsupported-workflow", "Path-filtered push CI cannot be verified automatically.", branch);
    return true;
  };
  const candidates = files.filter(file => {
    try { return triggers((parse(file.source) as { on?: unknown } | null)?.on); }
    catch (error) {
      if (error instanceof SetupFailure) throw error;
      throw new SetupFailure("unsupported-workflow", "Could not read the GitHub Actions push trigger.", branch);
    }
  });
  if (!candidates.length) throw new SetupFailure("missing-workflow", "Expected exactly one push workflow; none found.", branch);
  if (candidates.length > 1) throw new SetupFailure("ambiguous-workflow", "Expected exactly one push workflow; multiple found.", branch);
  return basename(candidates[0]!.path);
}

export function selectFactoryCiWorkflow(files: Parameters<typeof selectCiWorkflow>[0], target: string) {
  const workflow = selectCiWorkflow(files, target);
  const error = () => new SetupFailure("unsupported-workflow", "Use the same push workflow on the target and software-factory/** feature branches.", target);
  try {
    if (selectCiWorkflow(files, "software-factory/probe") !== workflow) throw error();
  } catch { throw error(); }
  return workflow;
}

export async function inspectRepository(projectPath: string) {
  const invalidCheckout = () => new SetupFailure("invalid-checkout", "Factory needs an accessible primary Git checkout.");
  const listing = await git(projectPath, "worktree", "list", "--porcelain", "-z").catch(() => { throw invalidCheckout(); });
  const entry = listing.split("\0")[0];
  if (!entry?.startsWith("worktree ")) throw invalidCheckout();
  const repository = await realpath(entry.slice("worktree ".length)).catch(() => { throw invalidCheckout(); });
  const invalidOrigin = () => new SetupFailure("invalid-origin", "Factory needs the same GitHub origin for fetch and push.");
  const remote = canonicalGitHubRemote(await git(repository, "remote", "get-url", "origin").catch(() => { throw invalidOrigin(); }));
  const push = canonicalGitHubRemote(await git(repository, "remote", "get-url", "--push", "origin").catch(() => { throw invalidOrigin(); }));
  if (!remote || remote !== push) throw invalidOrigin();
  return { repository, remote };
}
export async function discoverTarget(projectPath: string) {
  const { repository, remote } = await inspectRepository(projectPath);
  const originUnreachable = () => new SetupFailure("origin-unreachable", "Could not read or fetch the GitHub origin.");
  const head = await git(repository, "ls-remote", "--symref", "origin", "HEAD").catch(() => { throw originUnreachable(); });
  const branch = /^ref: refs\/heads\/([\w./-]+)\s+HEAD$/m.exec(head)?.[1];
  const noDefaultBranch = () => new SetupFailure("default-branch-unavailable", "Could not identify the GitHub default branch.");
  if (!branch || branch.startsWith("-")) throw noDefaultBranch();
  await git(repository, "check-ref-format", `refs/heads/${branch}`).catch(() => { throw noDefaultBranch(); });
  const scratch = `refs/software-factory/discovery/${digest(remote).slice(0, 20)}`;
  await git(repository, "fetch", "--no-tags", "--", "origin", `+refs/heads/${branch}:${scratch}`).catch(() => { throw originUnreachable(); });
  const names = (await git(repository, "ls-tree", "-r", "--name-only", scratch, "--", ".github/workflows"))
    .split("\n").filter(name => /^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(name));
  const workflows = await Promise.all(names.map(async path => ({ path, source: await git(repository, "show", `${scratch}:${path}`) })));
  return { repository, branch, githubRepository: remote, ciWorkflow: selectFactoryCiWorkflow(workflows, branch) };
}

export const repositoryId = (projectPath: string) => digest(projectPath);

export function homePaths(agentDirectory = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent")) {
  const directory = join(agentDirectory, "pi-chat", "software-factory");
  const settings = join(directory, "repositories.json");
  const pipelineModule = () => realpath(join(agentDirectory, "extensions", "pipeline", "core", "pipeline.ts")).catch(() => {
    throw new SetupFailure("pipeline-unavailable", "Could not locate the Pi pipeline extension on Home.");
  });
  return {
    pipelineModule,
    async read() {
      const raw = await readFile(settings, "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return undefined;
        throw error;
      });
      return raw === undefined ? [] : registrySchema.parse(JSON.parse(raw));
    },
    async save(value: RepositorySetup[]) { await writePrivateJson(settings, JSON.stringify(registrySchema.parse(value))); },
    async runtime(setup: RepositorySetup) {
      // Capacity changes must not change the state binding or replace existing worktrees.
      const binding = digest(JSON.stringify(homeSetupSchema.parse(setup)));
      const repo = digest(setup.scope.repository).slice(0, 24);
      const config: Config = {
        ...setup.target, stateFile: join(directory, `${binding}.json`), pipelineModule: await pipelineModule(),
        worktrees: join(homedir(), ".worktrees", basename(setup.target.repository), "software-factory"),
        previousWorktrees: join(directory, "worktrees", repo),
        remote: "origin", kaneoProjectId: setup.scope.projectId, factoryAssigneeId: setup.account, reviewerId: setup.reviewerId, statuses: setup.statuses,
        pollMs: 15_000, repairLimit: 2, ciTimeoutMs: 3_600_000, workerLimit: setup.workerLimit ?? defaultWorkerLimit,
      };
      return { config, binding };
    },
  };
}
