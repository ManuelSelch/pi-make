# Pi Make Home workspace

- **Revision:** 7, Factory desk (`factory`) approved in chat: “mockup approved. implement”. Overview remains a comparison.
- **Model:** Tiny Software Factory (TSF) lives on Home. One Factory run implements one task. No separate Factory tab.
- **Overview:** Put handoffs first, then show Activity and a small Factory summary side by side. Counts align at the top even when labels wrap. Narrow summaries use three columns. Open the full-width Factory map from the summary.
- **Factory desk:** Show the same map directly on Home, with Activity underneath. Narrow panes scroll the map horizontally without moving the filters or run details off-screen.
- **Map:** Shared stations, forward routes, and a visible rework lane. **Sync branch** brings the remote target into the worktree branch without publishing. **Local checks** verify that candidate separately. If the remote target moves, Factory can resync and recheck before any push.
- **Agent review:** Optional future branch, with separate entry and exit arrows. It does not replace human approval. Only the selected run’s known return path is highlighted, not an inferred travel history.
- **Map labels:** Counts only. Clicking a count filters the lists to that station, keeping the map counts stable. Click the count again or clear the filter to restore the Active runs, Queued, and Run history cards. Ticket titles and actions stay in the lists; Active runs starts expanded.
- **Run session:** Reply or steer in the composer. Show retry and candidate-review actions in context. Approve only after showing candidate and target; requesting changes returns the run to implementation. Confirm cancellation in the session menu.
- **Factory-level controls:** Keep filters, queue reload, history and runs without a session on Home. Production restart, remove-from-history, GitHub CI links and safety/eligibility checks must not disappear with the tab. Not all are simulated here.
- **Review:** Use **Several active runs**. Click the Implement count to see only those runs. Use the map-pin action on PIC-40 to trace its return from Push / CI. Clear the filter to show all lists. Click the Agent review count to see the optional branch. Open PIC-37 from Approval, request changes, and return to see its new position. All data and actions are simulated. Toolbar changes reset local interactions.
