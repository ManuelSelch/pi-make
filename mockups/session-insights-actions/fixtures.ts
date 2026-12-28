export type Suggestion = {
  id: string;
  repo: string;
  kind: "Prompt" | "Automation" | "Classifier";
  title: string;
  user: string;
  agent: string;
  next: string;
  evidence: { session: string; worktree: string; note: string }[];
};

export const suggestions: Suggestion[] = [
  {
    id: "verification", repo: "pi-chat", kind: "Automation", title: "Report the project pipeline separately from focused checks",
    user: "You asked for a documentation update, then had to report a failing pipeline.",
    agent: "The handoff listed passing capture or tooling checks without a separate project pipeline result.",
    next: "Have the handoff read the pipeline result and show Passed, Failed, or Not run. Report capture and CI separately.",
    evidence: [
      { session: "README image refresh", worktree: "main checkout", note: "Capture checks passed; the user followed up about the local pipeline." },
      { session: "README layout update", worktree: "docs-layout", note: "Focused checks passed; the user followed up about a pipeline failure." },
    ],
  },
  {
    id: "ui", repo: "pi-chat", kind: "Prompt", title: "Set a compact UI default before iterating",
    user: "You repeatedly asked to remove explanatory labels or move secondary content out of the main view.",
    agent: "Initial versions included keyboard hints, full question text, or redundant dialog copy.",
    next: "Try: “Keep the primary action and state visible. Put secondary details in the existing detail view; keep destructive warnings.”",
    evidence: [
      { session: "Quick Open keyboard behavior", worktree: "worktree-session-management", note: "Asked to remove shortcut hints and command descriptions." },
      { session: "Factory blocked state", worktree: "software-factory", note: "Wanted a state indicator, with the full question in the session." },
      { session: "Hide-folder dialog", worktree: "cleanup-folders", note: "Asked to shorten the dialog after seeing the copy." },
    ],
  },
  {
    id: "approval", repo: "pi-chat", kind: "Classifier", title: "Separate approval from the next instruction",
    user: "You approved a variant and also named what to use next.",
    agent: "The review counted repeated approval of the same decision as separate refinements.",
    next: "Label the decision and the next action independently. Count repeated approval once; never auto-approve from a text label.",
    evidence: [
      { session: "Worktree header prototype", worktree: "worktree-ui", note: "Two approvals referred to the same header variant." },
    ],
  },
];
