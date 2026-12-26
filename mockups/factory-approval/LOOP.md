# Factory: Home setup and approval before push

## Setup and trust

- Run on the user's existing Mac Home Pi Server. Reuse its active Kaneo connection and the active session repo's saved Kaneo project mapping. Persist the selected account's stable ID and linked repo identity in Home's own plugin state. Do not copy API tokens into Factory settings or begin polling a different repo because a browser tab changes.
- The plugin settings gear shows a single Kaneo account picker for the already-mapped repo. No manual config file. Require a real repo mapping and existing approved Pi pipeline; report missing prerequisites without pushing. One configured repo in this MVP.
- Discover the normal Git target and associated GitHub push CI from that repository. Do not guess if the remote, branch, or CI cannot be identified safely. Show the actual destination at approval. Keep the push permission explicit per candidate; choosing an account is not approval.
- Approval is a user action from the trusted Home UI, not an agent-callable tool and not inferred from Kaneo status. The server verifies the pending ticket, candidate SHA, target, expected remote base, and recorded passing checks.

## Loop

1. Assigned Todo → In progress → implement in the task worktree → integrate with remote base → run local checks on the sealed commit.
2. On green checks, persist the candidate SHA and base, move Kaneo to In review, and release the worker. The review shows the diff from that base to that SHA. Agent questions still use the separate Blocked state and are answered in the Pi session.
3. **Request changes** persists the feedback and returns to the same Pi session when a slot is available. The next candidate requires fresh checks and approval.
4. **Approve push** records a decision for that exact SHA and base. Recheck both before publishing. If main advanced or the candidate changed, discard the approval and return to Merge → Local checks → Approval. Never force-push.
5. On accepted push, wait for the push CI on the exact SHA. A repair after red CI goes through the same review gate. Mark Done only after green CI. Restart reconciles persisted pending decisions and pushes before acting, and never treats an ambiguous run as approved.

## Acceptance outcomes

- A mapped repo can enable the factory from Home settings by choosing only a Kaneo account. With no mapping or no approved local pipeline, it cannot publish.
- With pi-make closed, a green local candidate parks in In review. No push happens until the matching candidate is explicitly approved. Another queued task may take the worker.
- Feedback goes to the same session. Approval of an older candidate or base never publishes a replacement.
- Questions and existing Kaneo Tasks, session steering, and manual Git flows remain unchanged. No PR mode is introduced.
