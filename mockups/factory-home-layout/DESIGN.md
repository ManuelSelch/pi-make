# Factory Home layout (PIC-34)

- **Revision 2 — `compact` approved in chat** ("mockup approved") after review of One Home, compact. Spaced tabs and stacked sections remain comparison variants only.
- **Compact Home:** Keep Activity and Factory visible side by side where the pane has room, stacked otherwise. Factory shows a four-stage count strip and up to three direct handoffs under **Needs you**. Use **Show full workflow** to access all runs, filters, the full-width graph, queue, and history.
- **Human checkpoints:** A code review and a discussion about mockups and design use the existing review and agent-session paths. This does not add formal mockup/design workflow stages, automate any approvals, or change how checks, CI, or merge repairs work.
- **Spaced tabs:** Keep Activity as the default. Give both tab panels the same 16 px gap below the tab bar. Tabs keep the view short, but checking Factory takes a click.
- **Stacked sections:** Show Activity first and Factory below, with the same 16 px below each heading. Both share full content width so the workflow remains readable; long session lists can push Factory below the fold.
- All variants keep the same session groups, Factory filters, workflow, and row actions. The graph scrolls within its own area on narrow panes.
- Use fake sessions, runs, actions and dialogs only. The production plugin loading, navigation, new session entry points, review safeguards, and full action behavior are out of scope for the prototype and must remain intact.
- In Compact Home, find a ready session and a code review without switching views. Open the design discussion, then expand the full workflow and filter by repository. Use the empty state to check orientation. Toolbar changes reset local interactions.
