import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { expect, test, vi } from "vitest";
import { checkLocalPipeline, createCommands } from "../commands.js";
import type { Config } from "../config.js";

// Real Git and pipeline subprocesses may contend with other integration tests.
vi.setConfig({ testTimeout: 15_000 });
import type { Run } from "../state.js";

async function setup() {
  const root = await mkdtemp(join(await realpath(tmpdir()), "factory-git-"));
  const repository = join(root, "repo");
  const remote = join(root, "bare");
  const raw = (...args: string[]) => execFileSync("git", args, { stdio: "pipe" }).toString().trim();
  const git = (...args: string[]) => raw("-C", repository, ...args);
  raw("init", "--bare", remote);
  raw("init", "-b", "main", repository);
  git("config", "user.email", "factory@example.test"); git("config", "user.name", "Factory tester");
  await writeFile(join(repository, "feature.txt"), "initial\n");
  git("add", "feature.txt"); git("commit", "-m", "initial"); git("remote", "add", "origin", remote); git("push", "origin", "main");
  const pipelineModule = join(root, "fixture.ts");
  const pipeline = (body: string, suites = '{unit:{}}') => writeFile(pipelineModule, `
    export class Pipeline { async config() { return { suites: ${suites} }; } async run(selection, options) { ${body} } }
  `);
  await pipeline(`return [{suite: 'unit', outcome: 'passed'}];`);
  const config: Config = { repository, stateFile: join(root, "state.json"), worktrees: join(root, "worktrees"),
    previousWorktrees: join(root, "old-worktrees"), pipelineModule,
    remote: "origin", branch: "main", githubRepository: "test/repo", ciWorkflow: "ci.yml", kaneoProjectId: "test", factoryAssigneeId: "factory", reviewerId: "reviewer",
    statuses: { todo: "todo", progress: "doing", review: "review", done: "done" },
    pollMs: 2000, repairLimit: 2, ciTimeoutMs: 60000, workerLimit: 5,
  };
  const commands = createCommands(config, new AbortController().signal, async () => {});
  const item: Run = { id: "task", ticket: "T-1", title: "Test", step: "merge", since: 0, attempts: 0 };
  return { root, repository, remote, git, raw, commands, item, config, pipeline, pipelineModule };
}

test("local verification runs all suites, returns failure logs, and does not pass omitted suites", async () => {
  const f = await setup();
  const signal = new AbortController().signal;
  try {
    await f.pipeline(`
      if (selection !== 'all' || options.affectedBase !== undefined) throw new Error('expected full run');
      return [{suite: 'unit', outcome: 'passed'}];
    `, "{unit:{}, tooling:{}}");
    expect(await checkLocalPipeline(f.repository, f.pipelineModule, signal)).toMatchObject({
      ok: false, suites: [{ name: "unit", status: "passed" }, { name: "tooling", status: "not-run" }],
    });
    const logPath = join(f.root, "unit.log");
    await writeFile(logPath, "Failure output\n");
    await f.pipeline(`return [{suite: 'unit', outcome: 'failed', logPath: ${JSON.stringify(logPath)}}];`);
    expect(await checkLocalPipeline(f.repository, f.pipelineModule, signal)).toMatchObject({
      ok: false, failures: [{ suite: "unit", outcome: "failed", logPath }],
    });
    await f.pipeline("throw Object.assign(new Error('busy'), {code: 'PI_PIPELINE_BUSY'});");
    await expect(checkLocalPipeline(f.repository, f.pipelineModule, signal)).rejects.toThrow("Pi Pipeline is busy");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("uses readable, distinct branch and folder names with Git-safe slugs", async () => {
  const f = await setup();
  try {
    const item = { ...f.item, title: "Improve Fólder / structure: @{now}.lock" };
    const [path, other] = await Promise.all([
      f.commands.checkout(item), f.commands.checkout({ ...item, id: "another-task" }),
    ]);
    expect(other).not.toBe(path);
    expect(basename(path)).toMatch(/^T-1-improve-folder-structure-now-lock-[a-f0-9]{12}$/);
    expect(path).toBe(join(f.config.worktrees, basename(path)));
    expect(f.raw("-C", path, "branch", "--show-current")).toBe(`software-factory/${basename(path)}`);
    const restarted = createCommands(f.config, new AbortController().signal, async () => {});
    expect(await restarted.checkout({ ...item, worktree: path })).toBe(path);
    expect(await restarted.checkout({ ...item, id: "another-task", worktree: other })).toBe(other);
    expect(await f.commands.checkout({ ...item, attemptId: randomUUID() })).not.toBe(path);
    await access(path);
    const prefix = "A".repeat(47);
    const truncated = await f.commands.checkout({ ...item, id: "long-title", title: `${prefix} / next word` });
    expect(basename(truncated)).toMatch(new RegExp(`^T-1-${prefix.toLowerCase()}-[a-f0-9]{12}$`));
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("keeps a recorded Factory checkout at its original path without adopting it for a new run", async () => {
  const f = await setup();
  try {
    const key = createHash("sha256").update(`${f.config.kaneoProjectId}\0${f.item.id}`).digest("hex").slice(0, 20);
    const old = join(f.config.previousWorktrees, key);
    await mkdir(f.config.previousWorktrees);
    f.git("worktree", "add", "-b", `software-factory/${key}`, old, "main");
    expect(await f.commands.checkout({ ...f.item, worktree: old })).toBe(old);
    expect(await f.commands.checkout(f.item)).not.toBe(old);
    await expect(f.commands.checkout({ ...f.item, id: "another-task", worktree: old })).rejects.toThrow("ownership check failed");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
test("uses a separate worktree, checks the integrated SHA, and reconciles repeat push", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    expect(await f.commands.checkout(f.item)).toBe(path);
    const marker = (cwd: string) => f.raw("-C", cwd, "rev-parse", "--path-format=absolute", "--git-path", "pi-pipeline-no-auto");
    await access(marker(path));
    await expect(access(marker(f.repository))).rejects.toMatchObject({ code: "ENOENT" });
    expect(f.raw("-C", path, "status", "--porcelain")).toBe("");
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const result = await f.commands.integrate(f.item);
    if (result.kind !== "ready") throw new Error("expected integrated candidate");
    await f.pipeline(`
      if (selection !== 'all' || options.affectedBase !== '${result.candidate.base}') throw new Error('expected task base');
      return [{suite: 'unit', outcome: 'passed'}];
    `, "{unit:{}, tooling:{}}");
    expect(await f.commands.check(path, result.candidate, f.item)).toMatchObject({ ok: true, summary: { mode: "task", suites: [
      { name: "unit", status: "passed" }, { name: "tooling", status: "skipped" },
    ] } });
    expect(await f.commands.published(result.candidate.sha)).toBe(false);
    const cancelled = AbortSignal.abort();
    await expect(f.commands.push(path, result.candidate, cancelled)).rejects.toMatchObject({ name: "AbortError" });
    expect(await f.commands.published(result.candidate.sha)).toBe(false);
    expect(await f.commands.push(path, result.candidate)).toBe("accepted");
    expect(await f.commands.published(result.candidate.sha)).toBe(true);
    expect(await f.commands.push(path, result.candidate)).toBe("accepted");
    expect(f.raw("-C", f.remote, "rev-parse", "main")).toBe(result.candidate.sha);
    expect(f.git("rev-parse", "HEAD")).toBe(result.candidate.base);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

async function stageFixture(f: Awaited<ReturnType<typeof setup>>, path: string) {
  const integrated = await f.commands.integrate({ ...f.item, worktree: path });
  if (integrated.kind !== "ready") throw new Error("expected integrated candidate");
  return integrated.candidate;
}

test("stages and confirms only the task branch, including exact retries and fast-forward repairs", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    const branch = `software-factory/${basename(path)}`;
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const first = await stageFixture(f, path);
    await writeFile(join(f.repository, ".git", "hooks", "pre-push"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });

    expect(await f.commands.branchMatches(branch, first.sha)).toBe(false);
    expect(await f.commands.stageBranch(path, first, undefined)).toEqual({ kind: "accepted", branch });
    expect(await f.commands.stageBranch(path, first, undefined)).toEqual({ kind: "accepted", branch });
    expect(await f.commands.branchMatches(branch, first.sha)).toBe(true);
    expect(f.raw("-C", f.remote, "rev-parse", "main")).toBe(first.base);

    await writeFile(join(path, "feature.txt"), "repair\n");
    const repaired = await stageFixture(f, path);
    expect(await f.commands.stageBranch(path, repaired, undefined)).toEqual({ kind: "remote-changed" });
    expect(await f.commands.stageBranch(path, repaired, first.sha)).toEqual({ kind: "accepted", branch });
    expect(await f.commands.branchMatches(branch, first.sha)).toBe(false);
    expect(await f.commands.branchMatches(branch, repaired.sha)).toBe(true);

    f.raw("-C", f.remote, "update-ref", "-d", `refs/heads/${branch}`);
    expect(await f.commands.stageBranch(path, repaired, first.sha)).toEqual({ kind: "remote-changed" });
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("the advertised ref must match even when a racing remote edit could fast-forward", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    const branch = `software-factory/${basename(path)}`;
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const candidate = await stageFixture(f, path);
    let reads = 0;
    const commands = createCommands(f.config, new AbortController().signal, async () => {
      if (++reads === 2) f.git("push", "origin", `${candidate.base}:refs/heads/${branch}`);
    });

    expect(await commands.stageBranch(path, candidate, undefined)).toEqual({ kind: "remote-changed" });
    expect(await f.commands.branchMatches(branch, candidate.base)).toBe(true);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("a retry cannot accept a staged ref that disappears during preflight", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    const branch = `software-factory/${basename(path)}`;
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const candidate = await stageFixture(f, path);
    expect(await f.commands.stageBranch(path, candidate, undefined)).toEqual({ kind: "accepted", branch });
    let reads = 0;
    const commands = createCommands(f.config, new AbortController().signal, async () => {
      if (++reads === 2) f.raw("-C", f.remote, "update-ref", "-d", `refs/heads/${branch}`);
    });

    expect(await commands.stageBranch(path, candidate, undefined)).toEqual({ kind: "remote-changed" });
    expect(await f.commands.branchMatches(branch, candidate.sha)).toBe(false);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("never forces a branch update even when the expected remote SHA matches", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    const branch = `software-factory/${basename(path)}`;
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const candidate = await stageFixture(f, path);
    const other = f.git("commit-tree", `${candidate.base}^{tree}`, "-p", candidate.base, "-m", "remote edit");
    f.git("push", "origin", `${other}:refs/heads/${branch}`);

    await expect(f.commands.stageBranch(path, candidate, other)).rejects.toThrow();
    expect(await f.commands.branchMatches(branch, other)).toBe(true);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("rejects same-repo lookalikes, branch mismatches, and invalid ref or SHA arguments", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const candidate = await stageFixture(f, path);
    const forged = join(f.root, "forged");
    f.git("worktree", "add", "-b", "software-factory/forged", forged, candidate.sha);

    await expect(f.commands.stageBranch(forged, candidate, undefined)).rejects.toThrow("ownership check failed");
    await expect(f.commands.stageBranch(f.repository, candidate, undefined)).rejects.toThrow("ownership check failed");
    await expect(f.commands.stageBranch(path, candidate, "--force")).rejects.toThrow();
    await expect(f.commands.branchMatches("software-factory/task:refs/heads/main", candidate.sha)).rejects.toThrow();
    await expect(f.commands.branchMatches(`software-factory/${basename(path)}`, "--all")).rejects.toThrow();
    f.raw("-C", path, "switch", "-c", "software-factory/wrong");
    await expect(f.commands.stageBranch(path, candidate, undefined)).rejects.toThrow("ownership check failed");
    expect(f.git("ls-remote", "--heads", "origin")).toBe(`${candidate.base}\trefs/heads/main`);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("staging stops on dirty or stale candidates and observes cancellation before pushing", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const candidate = await stageFixture(f, path);

    await expect(f.commands.stageBranch(path, candidate, undefined, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    f.git("config", "status.showUntrackedFiles", "no");
    await writeFile(join(path, "untracked.txt"), "untracked edit\n");
    expect(await f.commands.stageBranch(path, candidate, undefined)).toEqual({ kind: "moved" });
    await rm(join(path, "untracked.txt"));

    let reads = 0;
    const commands = createCommands(f.config, new AbortController().signal, async () => {
      if (++reads !== 3) return;
      f.git("commit", "--allow-empty", "-m", "upstream moved");
      f.git("push", "origin", "main");
    });
    expect(await commands.stageBranch(path, candidate, undefined)).toEqual({ kind: "moved" });
    expect(await f.commands.branchMatches(`software-factory/${basename(path)}`, candidate.sha)).toBe(false);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test.each([".pi/pipeline.yaml", ".github/workflows/ci.yml"])("does not stage changes to %s", async file => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    await mkdir(dirname(join(path, file)), { recursive: true });
    await writeFile(join(path, file), "changed definition\n");
    const candidate = await stageFixture(f, path);

    await expect(f.commands.stageBranch(path, candidate, undefined)).rejects.toThrow("Pipeline or GitHub Actions definition changed.");
    expect(await f.commands.branchMatches(`software-factory/${basename(path)}`, candidate.sha)).toBe(false);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("CI queries the task branch when specified and the configured target otherwise", async () => {
  const f = await setup();
  try {
    const branch = `software-factory/${basename(await f.commands.checkout(f.item))}`;
    const commit = f.git("rev-parse", "HEAD");
    const output = JSON.stringify([{ status: "completed", conclusion: "success", url: "https://github.com/test/repo/actions/runs/1", headSha: commit, databaseId: 1 }]);
    await writeFile(join(f.root, "gh"), `#!/bin/sh\n[ "$1 $2 $3 $4 $5 $7 $8 $9" = 'run list --repo test/repo --branch --workflow ci.yml --commit' ] || exit 1\n[ "$6" = "$EXPECTED_BRANCH" ] && [ "\${10}" = '${commit}' ] || exit 1\nprintf '%s' '${output}'\n`, { mode: 0o700 });
    vi.stubEnv("PATH", `${f.root}:${process.env.PATH}`);
    vi.stubEnv("EXPECTED_BRANCH", "main");
    expect(await f.commands.ci(commit)).toMatchObject({ outcome: "green" });

    vi.stubEnv("EXPECTED_BRANCH", branch);
    expect(await f.commands.ci(commit, undefined, branch)).toMatchObject({ outcome: "green" });
    await expect(f.commands.ci(commit, undefined, "--help")).rejects.toThrow();
    await expect(f.commands.ci("--help", undefined, branch)).rejects.toThrow();
  } finally { vi.unstubAllEnvs(); await rm(f.root, { recursive: true, force: true }); }
});

test("cancelling local checks waits for the pipeline's signal handler to finish", async () => {
  const f = await setup();
  const controller = new AbortController();
  try {
    const path = await f.commands.checkout(f.item);
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const result = await f.commands.integrate(f.item);
    if (result.kind !== "ready") throw new Error("expected integrated candidate");
    const ready = join(f.root, "ready");
    const stopped = join(f.root, "stopped");
    await writeFile(f.pipelineModule, `import { writeFile } from 'node:fs/promises';
      import { setTimeout } from 'node:timers/promises';
      export class Pipeline { async config() { return { suites: { unit: {} } }; } async run(_, { signal }) {
        const finish = new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
        const timer = setInterval(() => {}, 1000);
        try { await writeFile(${JSON.stringify(ready)}, ''); await finish; await setTimeout(30); await writeFile(${JSON.stringify(stopped)}, ''); }
        finally { clearInterval(timer); }
        return [{ suite: 'unit', outcome: 'cancelled' }];
      } }`);
    const checked = f.commands.check(path, result.candidate, f.item, controller.signal);
    try { await expect.poll(() => access(ready).then(() => true, () => false), { timeout: 5000 }).toBe(true); }
    finally { controller.abort(); await checked; }
    await expect(checked).resolves.toMatchObject({ ok: false });
    await access(stopped);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("only the pipeline's typed busy error is returned as contention", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const result = await f.commands.integrate(f.item);
    if (result.kind !== "ready") throw new Error("expected integrated candidate");
    const failWith = (code: string) => f.pipeline(`throw Object.assign(new Error('Cannot start'), { code: '${code}' });`);
    await failWith("PI_PIPELINE_BUSY");

    expect(await f.commands.check(path, result.candidate, f.item)).toEqual({ kind: "busy" });
    await failWith("EACCES");
    await expect(f.commands.check(path, result.candidate, f.item)).rejects.toThrow();
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test.each(["incremental", "no matches", "missing evidence", "missing commit", "not an ancestor", "changed config"] as const)("rechecks upstream and repair changes: %s", async scenario => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const initial = await f.commands.integrate(f.item);
    if (initial.kind !== "ready") throw new Error("expected initial candidate");
    const { candidate } = initial;
    const suites = "{unit:{}, tooling:{}, browser:{}}";
    await f.pipeline(`return [{suite: 'unit', outcome: 'passed'}];`, suites);
    const previous = await f.commands.check(path, candidate, f.item);
    if (!("ok" in previous) || !previous.ok) throw new Error("expected initial pass");
    const localCheck = { ...candidate, configFingerprint: previous.configFingerprint, summary: previous.summary };
    const run: Run = { ...f.item, worktree: path, approval: { ...candidate, revision: randomUUID() }, localCheck };
    await writeFile(join(f.repository, "tooling.txt"), "upstream edit\n");
    f.git("add", "tooling.txt"); f.git("commit", "-m", "upstream edit"); f.git("push", "origin", "main");
    // The local repair and the upstream commit must both be in the comparison.
    await writeFile(join(path, "feature.txt"), "agent fix\n");
    const moved = await f.commands.integrate(run);
    if (moved.kind !== "ready") throw new Error("expected clean integration");
    const full = scenario !== "incremental" && scenario !== "no matches";
    if (scenario === "missing evidence") run.localCheck = undefined;
    if (scenario === "missing commit") localCheck.sha = "b".repeat(40);
    if (scenario === "not an ancestor") {
      localCheck.sha = f.git("commit-tree", `${candidate.sha}^{tree}`, "-p", candidate.base, "-m", "different candidate");
    }
    if (scenario === "changed config") localCheck.configFingerprint = "stale";
    const passed = (suite: string) => ({ suite, outcome: "passed" });
    const results = full ? [passed("unit"), passed("tooling"), passed("browser")] : scenario === "incremental" ? [passed("tooling")] : [];
    await f.pipeline(`
      if (selection !== 'all' || options.affectedBase !== ${full ? "undefined" : JSON.stringify(candidate.sha)}) throw new Error('wrong comparison');
      return ${JSON.stringify(results)};
    `, suites);
    expect(await f.commands.check(path, moved.candidate, run)).toMatchObject({ ok: true, summary: {
      mode: full ? "full" : "incremental", suites: [
        { name: "unit", status: full ? "passed" : "reused" },
        { name: "tooling", status: scenario === "no matches" ? "skipped" : "passed" },
        { name: "browser", status: full ? "passed" : "skipped" },
      ],
    } });
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("an approved repair without a usable baseline verifies fully; expanded scope stops before checks", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const initial = await f.commands.integrate(f.item);
    if (initial.kind !== "ready") throw new Error("expected initial candidate");
    const run = { ...f.item, worktree: path, approval: { ...initial.candidate, revision: randomUUID() } };
    await writeFile(join(path, "feature.txt"), "agent fix\n");
    const fixed = await f.commands.integrate(run);
    if (fixed.kind !== "ready") throw new Error("expected repaired candidate");
    expect(await f.commands.check(path, fixed.candidate, run)).toMatchObject({ ok: true, summary: { mode: "full" } });
    await f.pipeline("return [];");
    await expect(f.commands.check(path, fixed.candidate, run)).rejects.toThrow("Full pipeline omitted a suite.");

    await writeFile(join(path, "outside.txt"), "out of scope\n");
    const expanded = await f.commands.integrate(run);
    if (expanded.kind !== "ready") throw new Error("expected expanded candidate");
    expect(await f.commands.check(path, expanded.candidate, run)).toEqual({ kind: "scope" });
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("declines the old candidate when main advances and leaves conflicts in the task worktree", async () => {
  const f = await setup();
  try {
    const path = await f.commands.checkout(f.item);
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const result = await f.commands.integrate(f.item);
    if (result.kind !== "ready") throw new Error("expected integrated candidate");
    await writeFile(join(f.repository, "feature.txt"), "human edit\n");
    f.git("commit", "-am", "human edit"); f.git("push", "origin", "main");
    expect(await f.commands.check(path, result.candidate, f.item)).toEqual({ kind: "moved" });
    expect(await f.commands.push(path, result.candidate)).toBe("moved");
    await writeFile(join(path, "feature.txt"), "unreviewed edit\n");
    expect(await f.commands.check(path, result.candidate, f.item)).toEqual({ kind: "changed" });
    expect(await f.commands.integrate({ ...f.item, candidate: result.candidate })).toEqual({ kind: "changed" });
    f.raw("-C", path, "restore", "feature.txt");
    expect(await f.commands.integrate(f.item)).toEqual({ kind: "conflict" });
    expect(f.git("status", "--porcelain")).toBe("");
    expect(f.raw("-C", f.remote, "rev-parse", "main")).toBe(f.git("rev-parse", "HEAD"));
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
