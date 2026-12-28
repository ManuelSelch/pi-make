import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { expect, test } from "vitest";
import { createCommands } from "../commands.js";
import type { Config } from "../config.js";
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
  await writeFile(pipelineModule, 'export class Pipeline { constructor(readonly root: string) {} async run() { return [{suite:"unit", outcome:"passed"}]; } }');
  const config: Config = { repository, stateFile: join(root, "state.json"), worktrees: join(root, "worktrees"),
    previousWorktrees: join(root, "old-worktrees"), pipelineModule,
    remote: "origin", branch: "main", githubRepository: "test/repo", ciWorkflow: "ci.yml", kaneoProjectId: "test", factoryAssigneeId: "factory", reviewerId: "reviewer",
    statuses: { todo: "todo", progress: "doing", review: "review", done: "done" },
    pollMs: 2000, repairLimit: 2, ciTimeoutMs: 60000, workerLimit: 5,
  };
  const commands = createCommands(config, new AbortController().signal, async () => {});
  const item: Run = { id: "task", ticket: "T-1", title: "Test", step: "merge", since: 0, attempts: 0 };
  return { root, repository, remote, git, raw, commands, item, config, pipelineModule };
}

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
    expect(await f.commands.check(path, result.candidate, f.item)).toEqual({ ok: true, detail: "" });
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
      export class Pipeline { async run(_, { signal }) {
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
    const failWith = (code: string) => writeFile(f.pipelineModule, `export class Pipeline { async run() { throw Object.assign(new Error('Cannot start'), { code: '${code}' }); } }`);
    await failWith("PI_PIPELINE_BUSY");

    expect(await f.commands.check(path, result.candidate, f.item)).toEqual({ kind: "busy" });
    await failWith("EACCES");
    await expect(f.commands.check(path, result.candidate, f.item)).rejects.toThrow();
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test.each([
  { file: "unrelated.txt", revert: false, reused: true },
  { file: "tooling/setup.txt", revert: false, reused: false },
  { file: "package-lock.json", revert: false, reused: false },
  { file: "feature.txt", revert: true, reused: false },
])("local verification after upstream touches $file (reverted: $revert)", async ({ file, revert, reused }) => {
  const f = await setup();
  try {
    f.config.sensitivePaths = ["tooling/"];
    const path = await f.commands.checkout(f.item);
    await writeFile(join(path, "feature.txt"), "agent edit\n");
    const initial = await f.commands.integrate(f.item);
    if (initial.kind !== "ready") throw new Error("expected initial candidate");
    const { candidate } = initial;
    const originalPatch = await f.commands.inspect(path, candidate);
    await writeFile(f.pipelineModule, `export class Pipeline { async run(suite) {
      if (suite !== 'all') throw new Error('partial verification');
      return [{ suite: 'unit', outcome: 'passed' }];
    } }`);
    expect(await f.commands.check(path, candidate, f.item)).toEqual({ ok: true, detail: "" });
    const run = { ...f.item, worktree: path, candidate, approval: { ...candidate, revision: randomUUID() }, localCheck: { ...candidate, executedOn: candidate } };
    if (file.includes("/")) await mkdir(join(f.repository, "tooling"));
    await writeFile(join(f.repository, file), "upstream edit\n");
    f.git("add", file); f.git("commit", "-m", "upstream edit");
    if (revert) f.git("revert", "--no-edit", "HEAD");
    f.git("push", "origin", "main");

    expect(await f.commands.inspect(path, candidate)).toBe(originalPatch);
    expect(await f.commands.push(path, candidate)).toBe("moved");
    const moved = await f.commands.integrate(run);
    if (moved.kind !== "ready") throw new Error("expected clean integration");
    expect(moved.candidate.base).not.toBe(candidate.base);
    if (reused) await writeFile(f.pipelineModule, "throw new Error('pipeline should not run again');");
    expect(await f.commands.check(path, moved.candidate, run)).toEqual({ ok: true, detail: "", ...(reused ? { reused: true } : {}) });
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("same-file repairs run full checks; extending the reviewed file set stops before checks", async () => {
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
    expect(await f.commands.check(path, fixed.candidate, run)).toEqual({ ok: true, detail: "" });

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
