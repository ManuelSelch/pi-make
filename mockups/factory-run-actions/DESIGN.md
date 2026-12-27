# PIC-40: Factory run actions

- **Revision:** r1, approved for implementation in chat (“approved. implement”). Applies to the `home` and `repository` variants of `factory-run-actions`.
- **Cancel:** Run menu → Cancel run → confirmation. Available on active and waiting runs, not on unclaimed tasks in the queue. An in-flight push shows “Confirming push outcome…” before showing Cancelled and what reached the remote. Remote CI is not stopped.
- **History:** Finished runs use Run history. Cancelled rows retain Open session and offer explicit Restart run. Restart queues a new run without reopening the old one.
- **Remove:** Terminal run menu → Remove from history → separate confirmation. The tracker task, session, branch and worktree stay intact; history removal does not restart the task.
- **Preview:** Fake data only; session navigation and publish/restart outcomes are simulated. No remote, worker or tracker changes.
