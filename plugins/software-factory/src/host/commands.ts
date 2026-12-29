import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { checkSummary, type CheckSummary } from "../contract.js";
import { canonicalGitHubRemote, type Config } from "./config.js";
import type { Ports } from "./coordinator.js";
import type { Run } from "./state.js";

const exec = promisify(execFile);
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const slug = (value: string, limit: number) => {
  const truncated = value.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-+/, "").slice(0, limit);
  return truncated.endsWith("-") ? truncated.slice(0, -1) : truncated;
};
const sha = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
const taskBranch = (name: string) => `software-factory/${name}`;
const pipelineResult = z.object({ suite: z.string(), job: z.string().optional(), outcome: z.string(), changedDuringRun: z.boolean().optional(), excerpt: z.string().optional(), logPath: z.string().optional() });
const protectedDefinitions = [".pi/pipeline.yaml", ".github/workflows"];
const pipelineOutput = z.object({
  mode: checkSummary.shape.mode, configFingerprint: z.string(), suites: z.array(z.string()).min(1), interrupted: z.boolean(), results: z.array(pipelineResult),
}).nullable();
const ciResult = z.array(z.object({ status: z.string(), conclusion: z.string(), url: z.string().url(), headSha: z.string(), databaseId: z.number().int() }));
const pipelineRunner = `
const { Pipeline } = await import(process.argv[1]);
if (typeof Pipeline !== 'function') throw new Error('Invalid pipeline module');
const pipeline = new Pipeline(process.cwd());
const stop = new AbortController();
process.once('SIGTERM', () => stop.abort());
process.once('SIGINT', () => stop.abort());
const { createHash } = await import('node:crypto');
const config = await pipeline.config();
if (!config) throw new Error('No pipeline configuration');
const snapshot = JSON.stringify(config);
const configFingerprint = createHash('sha256').update(snapshot).digest('hex');
const comparison = JSON.parse(process.argv[2]);
// Omit the base to request Pi Pipeline's full run when evidence cannot be reused.
const mode = comparison && (comparison.mode === 'task' || comparison.configFingerprint === configFingerprint) ? comparison.mode : 'full';
const results = await pipeline.run('all', { signal: stop.signal, ...(mode === 'full' ? {} : { affectedBase: comparison.base }) }).catch(error => {
  if (error?.code === 'PI_PIPELINE_BUSY') return null;
  throw error;
});
const { open } = await import('node:fs/promises');
for (const result of results ?? []) if (result.outcome !== 'passed' && result.logPath) {
  const file = await open(result.logPath, 'r').catch(() => undefined);
  if (!file) continue;
  try { const stat = await file.stat(); const length = Math.min(stat.size, 4500); const buf = Buffer.alloc(length); const { bytesRead } = await file.read(buf, 0, length, stat.size - length); result.excerpt = buf.subarray(0, bytesRead).toString(); } finally { await file.close(); }
}
if (results !== null && JSON.stringify(await pipeline.config()) !== snapshot) throw new Error('Pipeline configuration changed during verification');
const first = results?.[0];
const interrupted = stop.signal.aborted || !!(config.prepare && results?.length === 1 && first?.suite === 'prepare' && !first.job && first.outcome !== 'passed');
process.stdout.write(JSON.stringify(results === null ? null : { mode, configFingerprint, suites: Object.keys(config.suites), interrupted, results }));
`;

async function runCommand(cancellation: AbortSignal, command: string, args: string[], cwd: string, timeout = 60_000, waitForStop = false) {
  cancellation.throwIfAborted();
  const running = exec(command, args, {
    cwd, signal: waitForStop ? undefined : cancellation, timeout, maxBuffer: 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" },
  });
  // Wait for the pipeline runner to cancel and reap its jobs before releasing the checkout.
  const abort = () => { running.child.kill("SIGTERM"); };
  if (waitForStop) cancellation.addEventListener("abort", abort, { once: true });
  try { return (await running).stdout.trim(); }
  finally { if (waitForStop) cancellation.removeEventListener("abort", abort); }
}

async function runPipeline(path: string, module: string, comparison: unknown, signal: AbortSignal) {
  const raw = await runCommand(signal, process.execPath, ["--import", import.meta.resolve("tsx"), "--input-type=module", "-e", pipelineRunner, module, JSON.stringify(comparison)], path, 1_800_000, true);
  return pipelineOutput.parse(JSON.parse(raw));
}

export async function checkLocalPipeline(path: string, module: string, signal: AbortSignal) {
  const output = await runPipeline(path, module, null, signal).catch(error => {
    signal.throwIfAborted();
    const stderr = (error as { stderr?: string }).stderr?.trim();
    throw new Error(stderr ? `Pi Pipeline could not run:\n${stderr.slice(0, 1500)}` : "Pi Pipeline could not run. Check its setup and approval.");
  });
  signal.throwIfAborted();
  if (!output) throw new Error("Pi Pipeline is busy. Wait for the other run to finish, then retry.");
  const failures = output.results.filter(result => result.outcome !== "passed");
  const suites: CheckSummary["suites"] = output.suites.map(name => ({ name,
    status: failures.some(result => result.suite === name) ? "failed" : output.results.some(result => result.suite === name) ? "passed" : "not-run",
  }));
  return { ok: !output.interrupted && !failures.length && suites.every(suite => suite.status === "passed"), suites,
    failures: failures.map(({ suite, job, outcome, logPath }) => ({ suite, job, outcome, logPath })),
    changed: output.results.some(result => result.changedDuringRun),
  };
}

export function createCommands(config: Config, signal: AbortSignal, verifyTarget?: () => Promise<void>) {
  const remoteRef = `refs/software-factory/${digest(`${config.remote}\0${config.branch}`).slice(0, 20)}`;
  const taskKey = (id: string) => digest(`${config.kaneoProjectId}\0${id}`);
  const run = (command: string, args: string[], cwd: string, timeout?: number, operation?: AbortSignal) =>
    runCommand(operation ? AbortSignal.any([signal, operation]) : signal, command, args, cwd, timeout);
  const git = (cwd: string, ...args: string[]) => run("git", ["-c", "core.hooksPath=/dev/null", ...args], cwd);
  const gitCommon = async (path: string) => realpath(await git(path, "rev-parse", "--path-format=absolute", "--git-common-dir"));
  async function verifyRemote() {
    if (verifyTarget) return verifyTarget();
    const [remote, push] = await Promise.all([
      git(config.repository, "remote", "get-url", config.remote),
      git(config.repository, "remote", "get-url", "--push", config.remote),
    ]);
    if ([remote, push].some(url => canonicalGitHubRemote(url) !== config.githubRepository)) throw new Error("The configured GitHub origin changed.");
  }
  let fetching = Promise.resolve();
  function fetchBase() {
    // All worktrees share this ref. Read it before another fetch can replace it.
    const operation = fetching.then(async () => {
      await verifyRemote();
      await git(config.repository, "fetch", "--no-tags", "--no-write-fetch-head", "--", config.remote, `+refs/heads/${config.branch}:${remoteRef}`);
      return sha.parse(await git(config.repository, "rev-parse", remoteRef));
    });
    fetching = operation.then(() => undefined, () => undefined);
    return operation;
  }
  async function ancestor(a: string, b: string, path: string) {
    return git(path, "merge-base", "--is-ancestor", a, b).then(() => true, error => {
      if ((error as { code?: number }).code === 1) return false;
      throw error;
    });
  }
  async function conflicts(path: string) { return (await git(path, "ls-files", "--unmerged")) !== ""; }
  type Candidate = NonNullable<Run["candidate"]>;
  const patchFiles = async (path: string, { base, sha }: Candidate) => new Set(
    (await git(path, "diff", "--name-only", "--no-renames", "-z", base, sha, "--")).split("\0").filter(Boolean),
  );
  async function checkComparison(path: string, candidate: Candidate, item: Run) {
    const previous = item.localCheck;
    if (!previous && !item.approval && !item.failedCheck) return { mode: "task", base: candidate.base };
    // Pipeline diffs from the merge base. Require the exact checked tree or the
    // comparison could miss changes introduced only on the previous candidate.
    if (previous?.configFingerprint && previous.summary && sha.safeParse(previous.sha).success &&
        await ancestor(previous.sha, candidate.sha, path).catch(() => false))
      return { mode: "incremental", base: previous.sha, configFingerprint: previous.configFingerprint };
    return null;
  }
  async function currentCandidate(path: string, candidate: Candidate) {
    return await git(path, "rev-parse", "HEAD") === candidate.sha &&
      !await git(path, "status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none");
  }
  async function assertCandidate(path: string, candidate: NonNullable<Run["candidate"]>) {
    if (!await currentCandidate(path, candidate)) throw new Error("Factory candidate changed after it was sealed.");
  }
  async function assertProtectedDefinitions(path: string, candidate: Candidate) {
    if (await git(path, "diff", "--no-ext-diff", "--no-textconv", "--name-only", candidate.base, candidate.sha, "--", ...protectedDefinitions))
      throw new Error("Pipeline or GitHub Actions definition changed.");
  }
  function branchRef(branch: string) {
    if (branch === config.branch || !/^software-factory\/[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(branch))
      throw new Error("Invalid Factory branch.");
    return `refs/heads/${branch}`;
  }
  async function advertisedBranch(ref: string) {
    await verifyRemote();
    const listing = await git(config.repository, "ls-remote", "--refs", "--", config.remote, ref);
    if (!listing) return undefined;
    const [oid, name, extra] = listing.split("\t");
    if (name !== ref || extra !== undefined) throw new Error("Unexpected Factory remote ref.");
    return sha.parse(oid);
  }
  // Compare the advertisement used by this push, not just a preflight read.
  // Git's receiver also checks that old OID when it updates the ref.
  async function writePushHook(hooks: string, ref: string, commit: string, expected: string) {
    const hook = [
      "#!/bin/sh", "IFS=' ' read -r local_ref local_sha remote_ref remote_sha || exit 1",
      `[ "$local_sha" = '${commit}' ] && [ "$remote_sha" = '${expected}' ] || exit 1`,
      `[ "$remote_ref" = '${ref}' ] || exit 1`,
      "if IFS=' ' read -r extra; then exit 1; fi", "exit 0",
    ].join("\n") + "\n";
    await writeFile(join(hooks, "pre-push"), hook, { mode: 0o700 });
  }
  async function ownedBranch(path: string) {
    const roots = await Promise.all([config.worktrees, config.previousWorktrees].map(root => realpath(root).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    })));
    const branch = taskBranch(basename(path));
    const invalid = () => new Error("Factory worktree ownership check failed.");
    if (!roots.includes(dirname(path))) throw invalid();
    const [top, common, primary, directory, head] = await Promise.all([
      git(path, "rev-parse", "--show-toplevel").then(top => realpath(top)), gitCommon(path), gitCommon(config.repository),
      git(path, "rev-parse", "--absolute-git-dir").then(directory => realpath(directory)), git(path, "branch", "--show-current"),
    ]);
    if (top !== path || common !== primary || directory === common || head !== branch) throw invalid();
    const marker = await lstat(join(directory, "pi-pipeline-no-auto")).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") throw invalid();
      throw error;
    });
    if (!marker.isFile()) throw invalid();
    return branch;
  }
  function taskCheckout(item: Run) {
    const key = taskKey(item.attemptId ? `${item.id}\0${item.attemptId}` : item.id);
    const previous = key.slice(0, 20);
    // Keep already-recorded checkouts in place; never discover or create one in the old root.
    if (item.worktree && basename(item.worktree) === previous) return { root: config.previousWorktrees, name: previous };
    // The coordinator saves the ticket and title at claim time, before any Git operations.
    const name = [slug(item.ticket, 24) || "task", slug(item.title, 48).toLowerCase(), key.slice(0, 12)].filter(Boolean).join("-");
    return { root: config.worktrees, name };
  }
  async function markWorktree(item: Run, path: string) {
    const { root, name } = taskCheckout(item);
    const expected = join(await realpath(root), name);
    if (await realpath(path) !== expected || await gitCommon(path) !== await gitCommon(config.repository) || await git(path, "branch", "--show-current") !== taskBranch(name))
      throw new Error("Factory worktree ownership check failed.");
    // The Pi pipeline extension reads this private Git worktree metadata, not a tracked config change.
    const marker = await git(path, "rev-parse", "--path-format=absolute", "--git-path", "pi-pipeline-no-auto");
    await writeFile(marker, "", { flag: "wx", mode: 0o600 }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
    return expected;
  }
  const ports: Pick<Ports, "checkout" | "prepareCiRepair" | "integrate" | "check" | "candidateCurrent" | "stageBranch" | "branchMatches" | "push" | "published" | "ci"> = {
    async checkout(item) {
      const { root, name } = taskCheckout(item);
      if (item.worktree) return markWorktree(item, item.worktree);
      await mkdir(root, { recursive: true, mode: 0o700 });
      const path = join(root, name);
      const found = await lstat(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return undefined;
        throw error;
      });
      if (!found) {
        const main = await fetchBase();
        await git(config.repository, "worktree", "add", "-b", taskBranch(name), "--", path, main);
      }
      return markWorktree(item, path);
    },
    async prepareCiRepair(path) {
      if (await git(path, "status", "--porcelain")) throw new Error("Cannot prepare a repair in a dirty checkout.");
      await git(path, "merge", "--ff-only", await fetchBase());
    },
    async integrate(item) {
      const path = await ports.checkout(item);
      const base = await fetchBase();
      if (item.candidate && !await currentCandidate(path, item.candidate)) return { kind: "changed" };
      const previousBase = item.candidate?.base ?? item.localCheck?.base ?? item.approval?.base;
      if (previousBase && !await ancestor(previousBase, base, path)) return { kind: "rewritten" };
      if (await conflicts(path)) return { kind: "conflict" };
      if (await git(path, "status", "--porcelain")) await git(path, "add", "-A", "--", ".");
      const staged = await git(path, "diff", "--cached", "--name-only");
      const mergeHead = await git(path, "rev-parse", "--verify", "-q", "MERGE_HEAD").catch(() => "");
      if (staged || mergeHead) await git(path, "commit", "-m", "chore(factory): prepare task candidate");
      let head = sha.parse(await git(path, "rev-parse", "HEAD"));
      if (!await ancestor(base, head, path)) {
        try { await git(path, "-c", "merge.autoStash=false", "merge", "--no-edit", base); }
        catch (error) { if (await conflicts(path)) return { kind: "conflict" }; throw error; }
        head = sha.parse(await git(path, "rev-parse", "HEAD"));
      }
      if (head === base || !await git(path, "diff", "--name-only", base, head, "--")) throw new Error("No change relative to main.");
      const candidate = { sha: head, base };
      await assertCandidate(path, candidate);
      return { kind: "ready", candidate };
    },
    async check(path, candidate, item, operation) {
      await markWorktree(item, path);
      if (!await currentCandidate(path, candidate)) return { kind: "changed" };
      if (await fetchBase() !== candidate.base) return { kind: "moved" };
      await assertCandidate(path, candidate);
      // Fail closed on modified pipeline definitions, even if an old approval exists for the new contents.
      await assertProtectedDefinitions(path, candidate);
      if (item.approval) {
        const files = await patchFiles(path, candidate);
        const reviewedFiles = await patchFiles(path, item.approval);
        if ([...files].some(file => !reviewedFiles.has(file))) return { kind: "scope" };
      }
      const comparison = await checkComparison(path, candidate, item);
      const output = await runPipeline(path, config.pipelineModule, comparison, operation ? AbortSignal.any([signal, operation]) : signal);
      if (output === null) return { kind: "busy" };
      const { mode, configFingerprint, results } = output;
      if (!await currentCandidate(path, candidate) || results.some(result => result.changedDuringRun)) return { kind: "changed" };
      const failed = results.filter(result => result.outcome !== "passed");
      const previousPasses = new Set(mode === "incremental" ? item.localCheck?.summary?.suites
        .filter(suite => suite.status === "passed" || suite.status === "reused").map(suite => suite.name) : []);
      const summary: CheckSummary = { mode, suites: output.suites.map(name => {
        const ran = results.some(result => result.suite === name);
        const status = failed.some(result => result.suite === name) ? "failed" : ran ? "passed" :
          output.interrupted || mode === "full" ? "not-run" : previousPasses.has(name) ? "reused" : "skipped";
        return { name, status };
      }) };
      if (!failed.length && summary.suites.some(suite => suite.status === "not-run")) throw new Error("Full pipeline omitted a suite.");
      return { ok: !failed.length, summary, configFingerprint,
        detail: failed.map(result => `${result.suite}${result.job ? `/${result.job}` : ""}: ${result.outcome}\n${result.excerpt ?? ""}`).join("\n").slice(-6500) };
    },
    async candidateCurrent(path, candidate) {
      await ownedBranch(await realpath(path));
      return currentCandidate(path, candidate);
    },
    async stageBranch(path, candidate, previous, operation) {
      operation?.throwIfAborted();
      const commit = sha.parse(candidate.sha);
      const base = sha.parse(candidate.base);
      const sealed = { sha: commit, base };
      const expected = previous === undefined ? undefined : sha.parse(previous);
      const checkout = await realpath(path);
      const branch = await ownedBranch(checkout);
      const ref = branchRef(branch);
      const advertised = await advertisedBranch(ref);
      if (commit === base || !await ancestor(base, commit, checkout)) throw new Error("A staged candidate must advance the verified remote base.");
      await assertProtectedDefinitions(checkout, sealed);
      operation?.throwIfAborted();
      if (advertised === commit) {
        const latest = await advertisedBranch(ref);
        operation?.throwIfAborted();
        return latest === commit ? { kind: "accepted", branch } : { kind: "remote-changed" };
      }
      if (advertised !== expected) return { kind: "remote-changed" };
      if (await fetchBase() !== base || !await currentCandidate(checkout, sealed)) return { kind: "moved" };

      const hooks = await mkdtemp(join(tmpdir(), "factory-stage-"));
      try {
        await writePushHook(hooks, ref, commit, expected ?? "0".repeat(commit.length));
        if (await fetchBase() !== base) return { kind: "moved" };
        await ownedBranch(checkout);
        if (!await currentCandidate(checkout, sealed)) return { kind: "moved" };
        operation?.throwIfAborted();
        // Use the verified repository's configuration. A started push settles before reconciliation.
        try {
          await run("git", ["-c", `core.hooksPath=${hooks}`, "-c", "push.followTags=false", "-c", "push.recurseSubmodules=no",
            "push", "--", config.remote, `${commit}:${ref}`], config.repository);
        } catch (error) {
          if (operation?.aborted) throw error;
          const latest = await advertisedBranch(ref);
          if (latest !== commit) {
            if (latest !== expected) return { kind: "remote-changed" };
            throw error;
          }
        }
        return { kind: "accepted", branch };
      } finally { await rm(hooks, { recursive: true, force: true }); }
    },
    async branchMatches(branch, commit) {
      const expected = sha.parse(commit);
      return await advertisedBranch(branchRef(branch)) === expected;
    },
    async published(commit) {
      // Confirmation can continue while another run uses the repository's normal base ref.
      const ref = `${remoteRef}-cancellation`;
      await verifyRemote();
      await git(config.repository, "fetch", "--no-tags", "--no-write-fetch-head", "--", config.remote, `+refs/heads/${config.branch}:${ref}`);
      return ancestor(commit, sha.parse(await git(config.repository, "rev-parse", ref)), config.repository);
    },
    async push(path, candidate, operation) {
      const current = await fetchBase();
      if (await ancestor(candidate.sha, current, path)) return "accepted";
      if (current !== candidate.base || !await currentCandidate(path, candidate)) return "moved";
      if (!await ancestor(candidate.base, candidate.sha, path)) throw new Error("An approved push must fast-forward the verified remote base.");
      const hooks = await mkdtemp(join(tmpdir(), "factory-push-"));
      const target = `refs/heads/${config.branch}`;
      try {
        await writePushHook(hooks, target, sha.parse(candidate.sha), sha.parse(candidate.base));
        await verifyRemote();
        operation?.throwIfAborted();
        // Do not abort git push once started. The caller reconciles against the remote after it settles.
        await run("git", ["-c", `core.hooksPath=${hooks}`, "-c", "push.followTags=false", "-c", "push.recurseSubmodules=no",
          "push", "--", config.remote, `${candidate.sha}:${target}`], config.repository);
      } catch (error) {
        if (operation?.aborted) throw error;
        const latest = await fetchBase();
        if (await ancestor(candidate.sha, latest, path)) return "accepted";
        if (latest !== current) return "moved";
        throw error;
      } finally { await rm(hooks, { recursive: true, force: true }); }
      return "accepted";
    },
    async ci(commit, operation, branch = config.branch) {
      operation?.throwIfAborted();
      sha.parse(commit);
      if (branch !== config.branch) branchRef(branch);
      const json = await run("gh", ["run", "list", "--repo", config.githubRepository, "--branch", branch, "--workflow", config.ciWorkflow,
        "--commit", commit, "--event", "push", "--limit", "20", "--json", "status,conclusion,url,headSha,databaseId"], config.repository, 60_000, operation);
      const match = ciResult.parse(JSON.parse(json)).filter(result => result.headSha === commit).sort((a, b) => b.databaseId - a.databaseId)[0];
      if (!match) return { outcome: "waiting" };
      const url = new URL(match.url);
      if (url.origin !== "https://github.com" || !url.pathname.toLowerCase().startsWith(`/${config.githubRepository.toLowerCase()}/actions/runs/`)) throw new Error("Unexpected CI origin or repository.");
      if (match.status !== "completed") return { outcome: "waiting", url: url.href };
      if (match.conclusion !== "failure") return { url: url.href, outcome: match.conclusion === "success" ? "green" : "unavailable" };
      operation?.throwIfAborted();
      const detail = await run("gh", ["run", "view", String(match.databaseId), "--repo", config.githubRepository, "--log-failed"], config.repository, 60_000, operation)
        .then(log => log.slice(-6500), () => "");
      return { url: url.href, outcome: "red", detail };
    },
  };
  return { ...ports, async inRepository(path: string) {
    const synced = await gitCommon(path).catch(() => "");
    if (!synced) return false;
    return relative(synced, await gitCommon(config.repository)) === "";
  } };
}
