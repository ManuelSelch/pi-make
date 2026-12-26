# TSF MVP: direct-mode loop

**Draft for review.** One opt-in server-side coordinator, one repo, one worker slot. No PRs, policy model, database, or daemon separate from Pi Server.

## Ownership and state

- **Kaneo:** assignment to the TSF account plus Todo is the start signal. Use configured IDs and actual board status slugs. Re-read the task before claiming; only the coordinator moves it to In progress. Kaneo has no conditional update, so enable only one coordinator for this mapping. Never treat reassignment or a manual status change as permission to overwrite the human's change.
- **Pi Server:** owns the scheduler and exposes a read-only board snapshot scoped to the enabled repo. Reuse the current session UI for answers and steering. Wait for a correlated turn outcome, not message admission; use a structured turn result: ready for checks, question, or blocker. A normal stop without a result is not success.
- **Worktree:** create or recover one deterministic branch per Kaneo task ID from the configured remote target. Do not merge into or alter the user's checked-out main. The agent edits in the worktree; the controller owns the push path and credentials.
- **Restart:** keep an atomically replaced, server-local run record outside the repo: task ID, worktree/branch, logical session ID, stage, attempt counters, pending question, any candidate or pushed SHA, and evidence references. Save intent before remote writes. Reconcile Kaneo, branch, candidate SHA and remote head before retrying. Never infer a successful push or CI run from agent output. If an interrupted action cannot be reconciled, pause for review rather than repeating it blindly.

## Transitions

| Stage | Rule and next step |
| --- | --- |
| Queued | An assigned Todo in the allowed project is eligible. Claim it with a free slot, move to In progress, then create/recover the worktree and start the Pi session. |
| Implementing | Ready with a candidate → merge. Question → enter Blocked, persist it and the session link, move the Kaneo task to In review and assign the reviewer; free the slot. Blocker or cancellation → stop and surface the reason. |
| Merge | Fetch main and integrate the task changes with it in the factory worktree. If the task already contains current main, no merge commit is needed. If there are conflicts, keep the stage at Merge and ask the same session to resolve them. Seal the resolved candidate and run fresh local checks. If it cannot resolve them within the repair cap, go to In review. |
| Local checks | Run the approved Pi pipeline suites against the exact integrated candidate SHA, even if the agent previously ran them. A red result returns the suite and log excerpt to the same session, within a configured repair cap. Missing approval/checks or a changed candidate blocks publishing. |
| Push | Push only the checked candidate, with a normal fast-forward update from the expected remote base. If main moved, return to Merge and run fresh local checks before attempting another push. Never force-push. |
| CI on main | Check the configured workflow for the accepted push's exact SHA on main, not the latest run by branch. Green → mark Done. Red → repair from the latest main without dropping intervening work, then run local checks again. Missing, cancelled, or timed-out CI is not green; pause with evidence. After the repair cap, go to In review, not Done. |
| Blocked: agent question | Reopen the same logical session. Accept an explicit answer to the current pending question through Pi; moving a card is not an answer. Persist it before resuming so a restart doesn't require the user to answer again. Resume Implementing (or Merge for a question about conflicts) and return Kaneo to In progress when the worker is available. |

- A red local check leaves remote main untouched. Red **CI on main** means the change is already published; repair is a new commit, not a rollback or history rewrite.
- Board snapshots show stage, time in stage, queue, a blocked indicator, and available session/CI references. The full question stays in the Pi session, not on the board. The plugin deactivates with Pi Server. Closing pi-make does not change run state.

## Acceptance cases to turn into executable scenarios

- **Opt-in and success:** An assigned Todo starts once with the desktop closed; an unassigned Todo and an assigned Backlog task don't start. Done requires green CI on the pushed SHA.
- **Local failure:** A red suite does not move remote main. The agent receives the failure and only a newly checked candidate can push.
- **Main CI failure:** A same-SHA red result returns to implementation; unrelated green CI cannot complete the task. Exhausting repairs leaves the reason in In review.
- **Question and restart:** A pending question survives restart. The worker slot is available to other work; answering once resumes the same task and session.
- **Push and restart:** If the remote accepted the candidate before the process restarted, reconcile that SHA and watch its CI without another push.
- **Merge conflict:** When main advances and conflicts with the patch, the agent receives the conflict in the existing session. Resolving it doesn't push anything; only fresh green checks for the integrated SHA permit a push. If main advances again, repeat Merge and Local checks rather than pushing stale work.

## Verify before implementing

- Check how a server plugin correlates a session turn result and reopens its saved history after restart. Persist the structured question separately; don't rely on an in-memory prompt waiter.
- Confirm the deployed Kaneo token can reassign tasks and publish a short review handoff, and that an answer/resume transition won't overwrite a manual board change.
- Confirm the existing Pi pipeline entry point supports an explicitly approved noninteractive run, and that the target repository has a usable push-triggered CI workflow.
- Start with read-only board RPCs. Keep controller credentials out of the agent environment and don't treat a worktree as an OS sandbox.
