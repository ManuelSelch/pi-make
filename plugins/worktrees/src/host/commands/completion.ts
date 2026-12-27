const worktreeSubcommands = [
  { value: "cleanup", label: "cleanup — interactively remove worktrees and optional local branches" },
  { value: "list", label: "list — show all worktrees" },
  { value: "prune", label: "prune — remove stale worktree metadata" },
  { value: "update", label: "update — merge the primary branch into the current worktree" },
];

export function completeWorktreeArguments(prefix: string) {
  const query = prefix.trimStart().toLowerCase();
  const matches = worktreeSubcommands.filter(item => item.value.startsWith(query));
  return matches.length ? matches : null;
}
