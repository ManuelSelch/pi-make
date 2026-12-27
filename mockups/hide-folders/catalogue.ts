export type Scope = "All" | "# Folders" | "% Worktrees" | "@ Sessions" | "/ Actions" | "Skills";
export type RowKind = "folder" | "worktree" | "session" | "action" | "skill";
export interface Row { title: string; kind: RowKind; path?: string; detail?: string; }

export const scopes: Scope[] = ["All", "# Folders", "% Worktrees", "@ Sessions", "/ Actions", "Skills"];
export const scopeKind: Partial<Record<Scope, RowKind>> = {
  "# Folders": "folder", "% Worktrees": "worktree", "@ Sessions": "session", "/ Actions": "action", Skills: "skill",
};
export const folders: Row[] = [
  ...["63te", "a9p4", "bw18", "cm62", "e4yr", "f9qc", "jx03"].map(id => ({
    kind: "folder" as const, title: "new-checkout", path: `/tmp/pi-chat-driver-${id}/command-repository/new-checkout`,
  })),
  { kind: "folder", title: "pi-chat", path: "~/Projects/pi-chat" },
  { kind: "folder", title: "studio", path: "~/Projects/studio" },
];
export const sessions: Row[] = folders.map((folder, index) => ({
  kind: "session", title: index < 7 ? "New checkout smoke test" : index === 7 ? "Quick Open review" : "Launch notes",
  path: folder.path, detail: folder.title,
}));
export const rows: Row[] = [
  { title: "New session", kind: "action" },
  ...folders,
  { title: "Open folder…", kind: "action" },
  { title: "quick-open-cleanup", kind: "worktree", path: "~/Projects/pi-chat-worktrees/quick-open-cleanup", detail: "pi-chat" },
  ...sessions,
  { title: "developer", kind: "skill", detail: "Implement and test changes" },
];
