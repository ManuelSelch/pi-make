import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { createLocalFactory } from "../local-tools.js";

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map(path => rm(path, { recursive: true, force: true }))); });
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "factory-local-"));
  dirs.push(root);
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git(root, "init", "-b", "main");
  git(root, "config", "user.name", "Factory test");
  git(root, "config", "user.email", "factory@example.com");
  git(root, "commit", "--allow-empty", "-m", "base");
  const projectPath = join(root, "checkout");
  const task = { id: "internal", ticketId: "APP-1", title: "First task", description: "Implement it." };
  let link: { projectPath: string; branch: string } | null = null;
  const create = vi.fn(async (_: string, branch: string, base = "refs/heads/main") => {
    git(root, "worktree", "add", "-b", branch, projectPath, base);
    return { projectPath, branch };
  });
  const kickoff = vi.fn(async () => "worker");
  const check = vi.fn(async () => ({ ok: true, suites: [{ name: "unit", status: "passed" as const }], failures: [] }));
  const sessions = vi.fn<() => Promise<Array<{ sessionId: string; status: "idle" | "running" }>>>().mockResolvedValue([]);
  const factory = createLocalFactory({
    async resolve() { return { task, repository: root, projectId: "project", checkout: link }; },
    create, async save(_source, _task, checkout) { link = checkout; return checkout; }, kickoff, check, sessions,
    async assertManual() {},
  });
  return { factory, create, kickoff, check, sessions, task, git, root, projectPath, signal: new AbortController().signal };
}

test("launches once using the task draft, then reuses the linked checkout without resending the kickoff", async () => {
  const { factory, create, kickoff, projectPath } = await fixture();
  const [first, second] = await Promise.all([factory.start("source", "APP-1"), factory.start("other", "internal")]);
  expect(first).toMatchObject({ checkout: { projectPath, branch: "app-1-first-task" }, sessionId: "worker", started: true });
  expect(second).toMatchObject({ checkout: { projectPath }, started: false });
  expect(create).toHaveBeenCalledTimes(1);
  expect(kickoff).toHaveBeenCalledExactlyOnceWith("source", projectPath, expect.stringContaining("Work on APP-1: First task\n\nImplement it."));
});

test("does not run checks while a worker is busy or the tree is dirty, and invalidates passed evidence when the target moves", async () => {
  const { factory, check, sessions, git, projectPath, root, signal } = await fixture();
  await factory.start("source", "APP-1");
  sessions.mockResolvedValue([{ sessionId: "worker", status: "running" }]);
  await expect(factory.verify("source", "APP-1", signal)).rejects.toThrow(/busy/);
  sessions.mockResolvedValue([{ sessionId: "worker", status: "idle" }]);
  await writeFile(join(projectPath, "change"), "content");
  await expect(factory.verify("source", "APP-1", signal)).rejects.toThrow(/clean/);
  expect(check).not.toHaveBeenCalled();
  git(projectPath, "add", "change");
  git(projectPath, "commit", "-m", "change");
  expect(await factory.verify("source", "APP-1", signal)).toMatchObject({ verification: { state: "passed", targetBranch: "main" } });
  expect(await factory.status("source", "APP-1")).toMatchObject({ verification: { state: "passed" } });
  git(root, "commit", "--allow-empty", "-m", "move target");
  expect(await factory.status("source", "APP-1")).toMatchObject({ verification: { state: "stale" } });
  await expect(factory.verify("source", "APP-1", signal)).rejects.toThrow(/target branch/);
  expect(check).toHaveBeenCalledTimes(1);
});

test("does not attest a commit when the target changes during checks", async () => {
  const { factory, check, git, projectPath, root, signal } = await fixture();
  await factory.start("source", "APP-1");
  git(projectPath, "commit", "--allow-empty", "-m", "change");
  check.mockImplementationOnce(async () => {
    git(root, "commit", "--allow-empty", "-m", "move target");
    return { ok: true, suites: [{ name: "unit", status: "passed" }], failures: [] };
  });
  expect(await factory.verify("source", "APP-1", signal)).toMatchObject({ verification: { state: "stale" } });
});
