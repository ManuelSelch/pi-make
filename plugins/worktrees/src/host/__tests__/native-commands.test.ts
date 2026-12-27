import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { planEnter } from "../commands/enter.js";
import { git, gitLong } from "../commands/git.js";
import { isInside } from "../commands/parse.js";
import { createWorktreeController } from "../commands/worktree-controller.js";

let home: string;
let repo: string;

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "pi-native-worktrees-")));
  vi.stubEnv("HOME", home);
  repo = join(home, "repo");
  expect(git(home, ["init", "-b", "main", repo]).ok).toBe(true);
  expect(git(repo, ["-c", "user.name=Tester", "-c", "user.email=test@example.test", "commit", "--allow-empty", "-m", "initial"]).ok).toBe(true);
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { force: true, recursive: true });
});

const context = (cwd: string, confirm = vi.fn(async () => false)) => ({ cwd, hasUI: true, ui: { confirm } }) as unknown as ExtensionContext;

test("runs Git by its system path even with an empty PATH", async () => {
  vi.stubEnv("PATH", "");
  expect(git(repo, ["rev-parse", "--show-toplevel"])).toEqual({ ok: true, output: repo });
  await expect(gitLong(repo, ["branch", "--show-current"])).resolves.toEqual({ ok: true, output: "main" });
  const aborted = AbortSignal.abort();
  await expect(gitLong(repo, ["rev-parse", "HEAD"], { signal: aborted })).resolves.toMatchObject({ ok: false, aborted: true });
});

test("creates a checkout, protects its dirty state, then removes only the checkout", async () => {
  const controller = createWorktreeController();
  const confirm = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const ctx = context(repo, confirm);
  const result = await controller.create(ctx, "feat/sample", "main");
  expect(result).toMatchObject({ ok: true, createdBranch: true, base: "main" });
  expect(await controller.create(ctx, "feat/sample")).toMatchObject({ ok: false, path: result.path });
  expect(controller.compactListText(ctx)).toContain("* main (active, primary)");
  expect(controller.resolve(ctx, "feat-sample")?.path).toBe(result.path);
  expect(controller.currentBranch(context(result.path))).toBe("feat/sample");
  await expect(controller.remove(ctx, "main")).rejects.toThrow("primary worktree");
  await expect(controller.remove(context(result.path), "feat/sample")).rejects.toThrow("current session");
  writeFileSync(join(result.path, "draft.txt"), "keep until confirmed");
  expect(controller.cleanupCandidates(ctx)).toContainEqual(expect.objectContaining({ dirty: true, mergedIntoPrimary: true, current: false }));
  await expect(controller.remove(ctx, "feat/sample")).resolves.toBe("The user declined. Worktree kept.");
  await expect(controller.remove(ctx, "feat/sample")).resolves.toBe("Removed feat/sample. Branch kept.");
  expect(controller.list(repo).map(worktree => worktree.branch)).toEqual(["main"]);
  expect(git(repo, ["branch", "--list", "feat/sample"]).output).toBe("feat/sample");
});

test("normalizes separators and trailing slashes without confusing sibling checkouts", () => {
  expect(isInside("C:\\Work\\Feature\\child\\", "c:/work/feature///")).toBe(true);
  expect(isInside("/work/feature-old", "/work/feature/")).toBe(false);
  const target = { path: "c:/work/feature", branch: "feature" };
  expect(planEnter("C:\\Work\\Feature\\", { file: null, onDisk: false }, target)).toMatchObject({ kind: "already-here" });
  expect(planEnter("/work/feature-old", { file: "session.jsonl", onDisk: true }, target)).toMatchObject({ mode: "fork", parentSession: "session.jsonl" });
  expect(planEnter("/work/feature-old", { file: "session.jsonl", onDisk: false }, target)).toMatchObject({ mode: "new", parentSession: null });
});
