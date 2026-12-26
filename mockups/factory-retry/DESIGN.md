# Factory: Retry local checks

- **Revision:** r1, default variant approved by the user for implementation. Reuses the existing Factory card.
- **Busy:** Retry applies to the saved pre-push candidate. The card waits at Local checks, then runs the full pipeline. Passing only enables Review changes.
- **Main moved:** Merge main before checking again. **Checkout changed:** Stop without checking or pushing; the person must inspect the worktree.
- All actions are simulated; no Factory, repository, pipeline, credentials, or tracker is connected. Changing the toolbar state resets the simulation.
