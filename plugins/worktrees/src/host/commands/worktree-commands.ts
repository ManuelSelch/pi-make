import type { CancellationSignal } from "@manuelselch/pi-sdk";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { WorktreeController } from "./worktree-controller.js";
import { pruneWorktrees } from "./git.js";
import { completeWorktreeArguments } from "./completion.js";
import { openCleanupSelector } from "./worktree-cleanup-ui.js";
import { normalizePath } from "./parse.js";
import { withUiLock } from "./ui-lock.js";
import { startCleanupProgress } from "./worktree-cleanup-progress.js";
import type { CleanupOutcome } from "./cleanup.js";

export function registerWorktreeCommands(
  pi: Pick<ExtensionAPI, "on" | "registerCommand">,
  controller: WorktreeController,
  activation: CancellationSignal,
): void {
  const activeProgress = new Set<ReturnType<typeof startCleanupProgress>>();
  pi.on("session_shutdown", () => {
    for (const progress of activeProgress) progress.dispose();
    activeProgress.clear();
  });
  pi.registerCommand("worktree", {
    description: "List, update, clean up, or prune Git worktrees",
    getArgumentCompletions: completeWorktreeArguments,
    handler: async (args, ctx) => {
      if (!ctx.hasUI || activation.aborted) return;

      const text = (args ?? "").trim();
      const route = (text.split(/\s+/)[0] ?? "").toLowerCase();
      const rest = text.slice(route.length).trim();

      const operation = new AbortController();
      const abort = () => operation.abort();
      activation.addEventListener("abort", abort, { once: true });
      const { signal } = operation;
      try {
        controller.requireRepo(ctx);
        switch (route || "list") {
          case "list":
            ctx.ui.notify(controller.compactListText(ctx), "info");
            return;
          case "update":
            if (rest) return ctx.ui.notify("Usage: /worktree update", "warning");
            ctx.ui.notify(await controller.update(ctx, signal), "info");
            return;
          case "cleanup": {
            if (rest) return ctx.ui.notify("Usage: /worktree cleanup", "warning");

            const candidates = controller.cleanupCandidates(ctx);
            const selected = await withUiLock(() => openCleanupSelector(ctx, candidates, signal));
            if (signal.aborted) return;
            if (selected === null) return ctx.ui.notify("Cleanup cancelled.", "info");
            if (selected.length === 0) return ctx.ui.notify("No worktrees selected.", "info");

            const byPath = new Map(candidates.map((candidate) => [normalizePath(candidate.worktree.path), candidate]));
            const selectedCandidates = selected.flatMap((selection) => {
              const candidate = byPath.get(normalizePath(selection.path));
              return candidate ? [{ selection, candidate }] : [];
            });
            const dirty = selectedCandidates.filter(({ candidate }) => candidate.dirty);
            const summaryLines = selectedCandidates.map(({ selection, candidate }) => {
              const branch = candidate.worktree.branch;
              const action = selection.deleteBranch && branch
                ? `delete local branch${candidate.mergedIntoPrimary ? "" : " (safe delete may keep it if unmerged)"}`
                : "keep local branch";
              return `• ${branch ?? candidate.worktree.path}: remove worktree, ${action}`;
            });
            if (dirty.length > 0) {
              summaryLines.push(
                "",
                `WARNING: uncommitted changes in ${dirty.length} worktree${dirty.length === 1 ? "" : "s"} will be lost.`,
              );
            }
            summaryLines.push("Remote branches are never deleted.");
            const approved = await withUiLock(() => ctx.ui.confirm("Review worktree cleanup", summaryLines.join("\n")));
            if (signal.aborted) return;
            if (!approved) return ctx.ui.notify("The user declined cleanup. Worktrees kept.", "info");

            const approvedDirtyPaths = new Set(dirty.map(({ candidate }) => candidate.worktree.path));
            const progress = startCleanupProgress(ctx.ui);
            activeProgress.add(progress);
            let outcome: CleanupOutcome;
            try {
              outcome = await controller.cleanup(ctx, selected, approvedDirtyPaths, signal, progress.update);
            } finally {
              activeProgress.delete(progress);
              progress.dispose();
            }
            ctx.ui.notify(outcome.text, outcome.results.every((result) => result.removed) ? "info" : "warning");
            return;
          }
          case "prune": {
            const result = pruneWorktrees(ctx.cwd);
            ctx.ui.notify(result.output || "Nothing to prune.", result.ok ? "info" : "error");
            return;
          }
          default:
            ctx.ui.notify(
              `Unknown subcommand "${route}". Type /worktree for available commands.`,
              "warning",
            );
        }
      } catch (err) {
        if (!signal.aborted) ctx.ui.notify(err instanceof Error ? err.message : String(err), "error");
      } finally {
        activation.removeEventListener("abort", abort);
      }
    },
  });
}
