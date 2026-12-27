import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { canonicalGitHubRemote, homePaths, selectCiWorkflow, type HomeSetup } from "../config.js";

test("persists multiple repository bindings and rejects a duplicate target or task project", async () => {
  const directory = await mkdtemp(join(tmpdir(), "factory-registry-"));
  const settings = homePaths(directory);
  const repo = (name: string): HomeSetup => ({
    target: { repository: `/repos/${name}`, githubRepository: `owner/${name}`, branch: "main", ciWorkflow: "ci.yml" },
    scope: { instance: "kaneo", repository: `/repos/${name}`, workspaceId: "workspace", projectId: name },
    account: "worker", reviewerId: "reviewer", statuses: { todo: "a", progress: "b", review: "c", done: "d" },
  });
  const alpha = repo("alpha");
  const beta = repo("beta");
  try {
    await settings.save([alpha, beta]);
    expect(await homePaths(directory).read()).toEqual([alpha, beta]);
    await expect(settings.save([alpha, { ...beta, target: { ...beta.target, githubRepository: alpha.target.githubRepository } }])).rejects.toThrow();
    await expect(settings.save([alpha, { ...beta, scope: { ...beta.scope, projectId: alpha.scope.projectId } }])).rejects.toThrow();
    expect(await settings.read()).toEqual([alpha, beta]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("uses the normal worktree root and names it after the primary checkout, not the mapped checkout", async () => {
  const agentDir = await mkdtemp(join(tmpdir(), "factory-config-"));
  try {
    const pipeline = join(agentDir, "extensions", "pipeline", "core");
    await mkdir(pipeline, { recursive: true });
    await writeFile(join(pipeline, "pipeline.ts"), "");
    const { config } = await homePaths(agentDir).runtime({
      target: { repository: join(agentDir, "repo"), branch: "main", githubRepository: "owner/repo", ciWorkflow: "ci.yml" },
      scope: { instance: "kaneo", repository: join(agentDir, "linked-checkout"), workspaceId: "workspace", projectId: "project" },
      account: "factory", reviewerId: "reviewer", statuses: { todo: "todo", progress: "doing", review: "review", done: "done" },
    });
    expect(config.worktrees).toBe(join(homedir(), ".worktrees", "repo", "software-factory"));
  } finally { await rm(agentDir, { recursive: true, force: true }); }
});

test("identifies one actual push workflow for the default branch without guessing", () => {
  const relevant = { path: ".github/workflows/tests.yml", source: "on:\n  push:\n    branches: [main]\n  pull_request:" };
  const skipped = { path: ".github/workflows/other.yml", source: "on:\n  push:\n    branches: [dev]" };
  expect(selectCiWorkflow([relevant, skipped], "main")).toBe("tests.yml");
  expect(() => selectCiWorkflow([relevant, { ...relevant, path: ".github/workflows/ci.yml" }], "main")).toThrow("exactly one");
  expect(() => selectCiWorkflow([skipped], "main")).toThrow("exactly one");
  expect(() => selectCiWorkflow([{ path: "path.yml", source: "on:\n  push:\n    paths: ['src/**']" }], "main")).toThrow("Path-filtered");
});

test("normalizes the GitHub target but excludes misleading origins and credentials", () => {
  expect(canonicalGitHubRemote("git@github.com:Owner/Repo.git")).toBe("owner/repo");
  expect(canonicalGitHubRemote("https://github.com.evil.example/owner/repo")).toBeUndefined();
  expect(canonicalGitHubRemote("https://user@github.com/owner/repo")).toBeUndefined();
});
