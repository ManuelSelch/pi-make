# Software Factory board

- **Review:** approved, revision 8, `software-factory / side-panel`. Explicit user approval: “approved. implement”.
- **Scope:** Read-only Factory tab beside Tasks in the desktop workspace. Kaneo remains the place to assign work. Direct to main only; one worker.
- **Layout:** Active run and seven-step progress strip first, then the queue and recent completions. Merge is separate from Push. Two return arrows lead from local checks and main CI back to Implementing. The graph carries the current stage and repairs. No separate current-state badge or local-log button. A conflict, retry, or handoff adds one contextual panel. At narrow widths the strip stacks and the return paths use labels.
- **Review states:** Waiting for CI, resolving merge conflicts, repairing local checks, repairing main CI, blocked by an agent question, needs review, and empty queue. Switch them via **States** in the shared toolbar.
- **Interactions:** A compact top-right icon opens a sample session, and CI evidence opens a sample run. A question activates a Blocked dot above Implementing and releases the worker. The board does not display the question; open the simulated Pi session to read and answer it. Toolbar state changes reload the frame and reset these interactions. No sends, pushes, or API calls happen.
- **Existing journeys:** Tasks, agent sessions, and manual Git actions remain unchanged. The mock shell shows only enough of the workspace to review the tab in context.
- **Behavior draft:** [Direct-mode loop and acceptance cases](LOOP.md). Review whether merge conflicts clearly stay local and require fresh checks before Push; CI failures are post-push.
