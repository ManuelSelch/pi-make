# Factory branch CI

- **Revision 3, session variant, approved.** The user approved this revision for implementation in chat. Review in the existing Diff Viewer plugin; no Factory diff or review modal. **Approve run** is directly on the session's Factory card. No PRs.
- Name the active agent stage **Working** for all task types, without separate mockup or implementation substates. Keep mockup approval in session chat, distinct from publish approval.
- Local checks pass → push the existing feature branch → review and branch CI run independently. Publish to `main` only with approval, exact-commit green CI, and no pause. A moved `main` requires fresh checks; a remote feature-branch edit stops publication rather than being overwritten.
- A paused run can keep observing CI. On repair-limit handoff, recheck CI or send a normal message in the same session; neither starts a new run. Chat feedback does not approve publication or lift an explicit pause. Pausing or cancelling does not undo a published commit.
- Main CI still gates completion and session archival. Post-publish reconciliation is not simulated in this revision.
- The toolbar selects starting states. The mock CI controls simulate remote outcomes. The composer stands in for normal session chat. No live GitHub, Kaneo, or Diff Viewer connection. Toolbar state changes reset local interactions.
