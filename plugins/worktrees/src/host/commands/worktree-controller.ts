import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  assessRemoval,
  formatCompactWorktrees,
  formatWorktrees,
  isInside,
  resolveWorktree,
  type WorktreeInfo,
} from "./parse.js";
import {
  createWorktree,
  deleteLocalBranch,
  isBranchMerged,
  isDirty,
  isDirtyAsync,
  listWorktrees,
  listWorktreesAsync,
  mergeBranch,
  removeWorktree,
  repoToplevel,
} from "./git.js";
import { runMerge, type MergeDeps, type MergeOutcome } from "./merge.js";
import { runCleanup, type ApprovedCleanupTarget, type CleanupCandidate, type CleanupOutcome, type CleanupProgress } from "./cleanup.js";
import type { WorktreesServices } from "../index.js";
import { withUiLock } from "./ui-lock.js";

type UiContext = ExtensionContext;
type MergeOptions = { signal?: AbortSignal; confirm?: MergeDeps["confirm"] };

export interface WorktreeController {
  requireRepo(ctx: UiContext): string;
  list(cwd: string): WorktreeInfo[];
  listText(ctx: UiContext): string;
  compactListText(ctx: UiContext): string;
  resolve(ctx: UiContext, target: string): WorktreeInfo | null;
  currentBranch(ctx: UiContext): string | null;
  create(ctx: UiContext, branch: string, base?: string, signal?: AbortSignal): ReturnType<typeof createWorktree>;
  merge(ctx: UiContext, branch: string, options?: MergeOptions): Promise<MergeOutcome>;
  update(ctx: UiContext, signal?: AbortSignal): Promise<string>;
  remove(ctx: UiContext, targetName: string, signal?: AbortSignal): Promise<string>;
  cleanupCandidates(ctx: UiContext): CleanupCandidate[];
  cleanup(
    cwd: string,
    selections: ApprovedCleanupTarget[],
    withSessionScope: WorktreesServices["withSessionScope"],
    signal: AbortSignal,
    onProgress: (progress: CleanupProgress) => void,
  ): Promise<CleanupOutcome>;
}

export function createWorktreeController(): WorktreeController {
  function requireRepo(ctx: UiContext): string {
    const top = repoToplevel(ctx.cwd);
    if (!top) throw new Error("Not inside a git repository.");
    return top;
  }

  function list(cwd: string): WorktreeInfo[] {
    return listWorktrees(cwd);
  }

  function dirtyPaths(worktrees: WorktreeInfo[]): Set<string> {
    return new Set(worktrees.filter((worktree) => isDirty(worktree.path)).map((worktree) => worktree.path));
  }

  function listText(ctx: UiContext): string {
    const worktrees = list(ctx.cwd);
    return formatWorktrees(worktrees, dirtyPaths(worktrees));
  }

  function compactListText(ctx: UiContext): string {
    const worktrees = list(ctx.cwd);
    return formatCompactWorktrees(worktrees, dirtyPaths(worktrees), ctx.cwd);
  }

  function resolve(ctx: UiContext, target: string): WorktreeInfo | null {
    return resolveWorktree(list(ctx.cwd), target);
  }

  function currentBranch(ctx: UiContext): string | null {
    const current = list(ctx.cwd).find((w) => isInside(ctx.cwd, w.path));
    return current?.branch ?? null;
  }

  function merge(ctx: UiContext, rawBranch: string, { signal, confirm }: MergeOptions = {}): Promise<MergeOutcome> {
    requireRepo(ctx);
    return runMerge(ctx.cwd, list(ctx.cwd), rawBranch, {
      isDirty,
      confirm,
      mergeBranch: (primaryPath, branch) => mergeBranch(primaryPath, branch, { signal }),
      removeWorktree: (cwd, path, force) => removeWorktree(cwd, path, force, { signal }),
    });
  }

  async function update(ctx: UiContext, signal?: AbortSignal): Promise<string> {
    requireRepo(ctx);
    const worktrees = list(ctx.cwd);
    const primary = worktrees.find((worktree) => worktree.primary);
    const current = worktrees.find((worktree) => isInside(ctx.cwd, worktree.path));
    if (!primary?.branch) throw new Error("Could not determine the primary branch.");
    if (!current?.branch || current.primary) {
      throw new Error("/worktree update must be run inside a named feature worktree.");
    }
    if (isDirty(current.path)) {
      throw new Error(`Worktree ${current.path} has uncommitted changes — commit or stash them first.`);
    }
    if (!ctx.hasUI) throw new Error("Updating needs the user's confirmation and no UI is available (fail-closed).");
    const approved = await withUiLock(() => ctx.ui.confirm(
      "Update worktree",
      `Merge primary branch "${primary.branch}" into "${current.branch}"?`,
    ));
    if (!approved) return "The user declined the update.";
    const result = await mergeBranch(current.path, primary.branch, { signal });
    if (!result.ok) throw new Error(result.message);
    return `Merged ${primary.branch} into ${current.branch}.`;
  }

  function cleanupCandidates(ctx: UiContext): CleanupCandidate[] {
    const worktrees = list(ctx.cwd);
    const primary = worktrees.find((worktree) => worktree.primary);
    return worktrees.map((worktree) => ({
      worktree,
      current: isInside(ctx.cwd, worktree.path),
      dirty: isDirty(worktree.path),
      mergedIntoPrimary: Boolean(
        worktree.branch && primary?.branch && isBranchMerged(primary.path, worktree.branch, primary.branch),
      ),
    }));
  }

  async function cleanup(
    cwd: string,
    selections: ApprovedCleanupTarget[],
    withSessionScope: WorktreesServices["withSessionScope"],
    signal: AbortSignal,
    onProgress: (progress: CleanupProgress) => void,
  ): Promise<CleanupOutcome> {
    return runCleanup(cwd, selections, {
      signal,
      onProgress,
      listWorktrees: () => listWorktreesAsync(cwd, signal),
      isDirty: path => isDirtyAsync(path, signal),
      async removeWorktree(path, force) {
        try {
          return await withSessionScope([path], async ({ sessions }) => sessions.length
            ? { ok: false, output: "Close sessions in this worktree before removing it." }
            : removeWorktree(cwd, path, force, { signal }), { includeDescendants: true });
        } catch (error) {
          if ((error as { code?: string })?.code !== "sessionBusy") throw error;
          return { ok: false, output: "A session is using this worktree." };
        }
      },
      deleteBranch: branch => deleteLocalBranch(cwd, branch, { signal }),
    });
  }

  async function remove(ctx: UiContext, targetName: string, signal?: AbortSignal): Promise<string> {
    requireRepo(ctx);
    const target = resolve(ctx, targetName.trim());
    if (!target) throw new Error(`No worktree matches ${JSON.stringify(targetName)}. Use /worktree.`);

    const dirty = isDirty(target.path);
    const risk = assessRemoval(target, ctx.cwd, dirty);
    if (!risk.ok && !risk.confirmable) {
      throw new Error(`Refusing to remove ${target.path}: ${risk.reasons.join("; ")}.`);
    }
    if (!risk.ok && risk.confirmable) {
      if (!ctx.hasUI) {
        throw new Error(
          `Refusing to remove ${target.path}: ${risk.reasons.join("; ")} (no UI to confirm — fail-closed).`,
        );
      }
      const approved = await withUiLock(() => ctx.ui.confirm(
        "Remove dirty worktree",
        `${target.path} has uncommitted changes that will be LOST. Remove anyway?`,
      ));
      if (!approved) return "The user declined. Worktree kept.";
    }

    const result = await removeWorktree(ctx.cwd, target.path, dirty, { signal });
    if (!result.ok) throw new Error(result.output);
    return `Removed ${target.branch ?? target.path}. Branch kept.`;
  }

  async function create(ctx: UiContext, branch: string, base?: string, signal?: AbortSignal) {
    return createWorktree(ctx.cwd, branch, base, { signal });
  }

  return {
    requireRepo,
    list,
    listText,
    compactListText,
    resolve,
    currentBranch,
    create,
    merge,
    update,
    remove,
    cleanupCandidates,
    cleanup,
  };
}
