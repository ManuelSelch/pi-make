# Software Factory

- Each configured repository has an independent coordinator and defaults to five workers. A run is one execution of a task; a worker executes one agent turn in that run's isolated worktree. Extra tasks wait when all workers are busy.
- Waiting for a reply, push approval, or GitHub CI does not occupy a worker. Resumed agent turns use available slots without interrupting active turns.
- **Home → Factory** shows active stage counts and **Needs you** alongside session Activity. Open code review or an agent discussion directly. **Show full workflow** reveals active task lanes, repository and status filters, queue, and run history. A return branch appears only when a task takes it. The transcript-side Factory panel stays scoped to the current repository.
- Assign Kaneo Todo tasks to the selected Factory account. In **Show full workflow**, select the repository and click the reload icon. Factory scans Kaneo once and starts eligible tasks up to the available worker capacity. Unstarted tasks wait for another reload; idle repositories do not poll Kaneo.
- Started runs progress on the server without further reloads. Factory uses a task worktree, integrates the candidate, runs the approved local Pi pipeline, and pauses for review. A green local run does not publish.
- **Review changes** shows the checked commit and target. **Approve run** authorizes publishing within the original task scope for this run only. **Request changes** sends feedback back to the same Pi session before approval. The board shows run approval separately from local verification.
- Use the Factory session icon to answer questions or give mockup feedback in chat, even while Kaneo handoff is in progress. Your reply appears once in the transcript. Both boards show **Reply queued** until a worker can resume the same session, then **Implementing**. Rejections appear in that session.
- If a turn ends without a result, Factory releases the worker and shows **Paused — continue in session**. Open the same session and send a message to queue a new turn for the same run and worktree. A resumed turn that stops without a result can be resumed again.
- Messages during an active turn steer it unless the Factory is awaiting a reply. Mockup approval in chat resumes implementation; it never replaces explicit run approval. Question and reply text are not in the board RPC.

## Set up on Home

1. On your normal Pi Home server, configure Kaneo and map the repository in **Tasks**. The Home Kaneo account must be able to read workspace members, update task status, and assign tasks.
2. From **Settings → Plugins**, enable **Software Factory** and open its gear. Choose **Add repository**, select an accessible repo already mapped in Tasks, and choose its **Kaneo account**. No session is needed in Factory settings. Repos can use the same account, but must have distinct GitHub targets and Kaneo projects. If upgrading from the original single-repo setup, add that repo again with the same account and mapping to reuse its saved runs.
3. The repo must use a GitHub `origin` for fetch and push and have one discoverable push workflow for the default branch. Tags-only workflows are ignored; ambiguous branch filters, path-filtered push workflows, or multiple applicable workflows stop setup instead of guessing. Configure normal Git and GitHub CLI access on Home.
4. Install the Pi pipeline extension in Home's Pi agent directory and approve the repo's real `.pi/pipeline.yaml` in Pi. The factory can't grant approvals or publish a change to the pipeline or GitHub Actions workflow itself. Use the pipeline extension with `affectedBase` and worktree-local opt-out support. Factory-owned worktrees skip after-agent runs without changing the approved config or disabling manual checks.

- If setup is blocked, the repository form identifies the check to fix. Workflow errors refer to the branch on GitHub, not unpushed local files. Reopen the form to rerun selection checks; after fixing a Save error, retry **Save**.
- To override the limit, stop the Home server and set a positive integer `workerLimit` on the repository entry in `<Pi agent directory>/pi-chat/software-factory/repositories.json`. Omit it for five. Restart Home to apply it; the change preserves saved runs and worktrees. The account settings UI does not edit this limit.
- The gear lists configured repos and lets you edit an idle repo’s account. **Remove from Factory** takes effect immediately for an idle repo and leaves Tasks mappings, saved runs, and worktrees intact. Active work, questions, and pending approvals block removal. Re-add the repo with the same configuration to see its saved runs again.

## Cancel or remove a run

- Open the run’s menu in **Show full workflow** or the repository’s Factory panel and choose **Cancel run**. This stops further dispatch for that run, requests a stop of its agent or local checks, and leaves other runs enabled. Unclaimed tasks in the queue are not Factory runs yet.
- An in-flight push is not interrupted. Factory checks whether its candidate reached the target branch before showing the cancellation outcome. It retries an unavailable remote without holding the worker once the push process settles. It does not revert commits or stop GitHub CI.
- **Cancelled** runs keep their session and worktree. They are not picked up again automatically, even if the Kaneo card goes back to Todo. **Restart run** in history queues a fresh attempt with its own session and worktree if the task is still eligible. Cancellation itself does not move or reassign the Kaneo card.
- **Remove from history** asks separately and is available only for ended runs. It hides the row and retains the dispatch record so it cannot requeue the task. This does not delete the Kaneo task, session, branch, or worktree.

## Publishing and recovery

- If another run holds the pipeline lock, Factory waits in **Local checks** for up to five minutes. **Retry local checks** resumes an eligible handoff using the saved candidate. An edited worktree or rewritten target history stops for inspection.
- Factory passes the first candidate's target base to Pi Pipeline. Later checks compare against the last successful candidate, including upstream commits and repairs. If that commit is unavailable or not an ancestor, the pipeline configuration changed, or a retry has no usable record, Factory requests a full local run.
- Pi Pipeline owns suite path rules, suite selection and its full-run fallback. Define shared inputs in `.pi/pipeline.yaml`; Factory no longer uses `target.sensitivePaths`. The board shows suites that ran, were reused from a previous pass, or were skipped as unaffected.
- Dragging the Kaneo card does not approve the run. Repairs must stay within the original task and reviewed files; if they need broader scope, Factory stops instead of reopening approval. The final push still checks the advertised base and must fast-forward.
- Factory serializes pushes, not CI waits. Full GitHub push CI runs on each published commit. If CI fails, the commit is already on the remote; a same-scope repair keeps run approval but needs fresh local and GitHub checks. Done requires green push CI on the exact final commit.
- The server can continue with pi-make closed. A restart reuses the saved candidate, approval, and session; an interrupted agent turn stops for review. Disable Factory before restarting or changing its Kaneo dependency.
- New Factory checkouts live under `~/.worktrees/<repo>/software-factory/`. The folder and `software-factory/` branch use the ticket and title saved at claim time, plus a short task-specific suffix. Already-recorded checkouts stay where they are.
- Keep one configured coordinator per repo across servers. The Factory retains worktrees for review; a worktree is not an OS sandbox. Use trusted tasks and a narrowly scoped identity, and do not expose an unauthenticated Home server.
