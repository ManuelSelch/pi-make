# Software Factory

## Agent-led local work

- Enable **Software Factory**, **Tasks (Kaneo)**, and **Worktrees**. Map the repository in Tasks. No Factory repository setup or GitHub connection is needed for these tools.
- `factory_start` takes a task ID or ticket such as `APP-42` in the current repository’s mapped project. It uses the same branch name, task link, and prompt as **Start work**, but sends the prompt in a new session. An existing link is returned without creating another worker or resending the prompt. Tasks assigned to the automatic Factory account are not started by these tools.
- `factory_status` shows the linked checkout, open sessions, last worker report, and local verification. An idle worker is not necessarily ready. Worktree links survive server restarts; reports and verification evidence are kept only for the current plugin activation.
- `factory_verify` runs the full approved Pi pipeline in an idle, clean task worktree. The task branch must contain the current commit of the primary checkout’s local branch. If the task commit, target branch, or target commit changes, previous evidence becomes stale. No fetch, push, merge, or CI is triggered by these tools. Review and merge separately with Worktrees.

## Automatic work

- Each configured repository has an independent coordinator and defaults to five workers. A run is one execution of a task; a worker executes one agent turn in that run's isolated worktree. Extra tasks wait when all workers are busy.
- Waiting for a reply, push approval, or GitHub CI does not occupy a worker. Resumed agent turns use available slots without interrupting active turns.
- **Home** shows a compact Sessions inbox above Tiny Software Factory. Sessions linked to reachable active Factory runs appear only in Factory; the full session inbox is unchanged. Select a station count to filter Active runs; clear it to restore Active runs and Queued. Pin a run to see its station and recorded rework path. Done is the output arrow after successful CI, not a station.
- Assign Kaneo Todo tasks to the selected Factory account. On Home, select the Factory repository and click the reload icon. Factory scans Kaneo once and starts eligible tasks up to the available worker capacity. Unstarted tasks wait for another reload; idle repositories do not poll Kaneo.
- Started runs progress on the server without further reloads. Factory syncs the task worktree with the target, runs the approved local Pi pipeline, then pushes the existing feature branch to start GitHub CI. That push does not update the target branch.
- Review the worktree using Diff Viewer. **Approve run** authorizes target publication within the original task scope. You can approve while feature branch CI is still running. **Pause publication** holds the target push without stopping CI; resuming does not approve the run. Send review feedback through the same session chat.
- Use the Factory session icon to answer questions or give mockup feedback in chat, even while Kaneo handoff is in progress. Your reply appears once in the transcript. Home and the run’s transcript show **Reply queued** until a worker can resume the same session, then **Implementing**. Rejections appear in that session.
- If a turn ends without a result, Factory releases the worker and shows **Paused — continue in session**. Open the same session and send a message to queue a new turn for the same run and worktree. A resumed turn that stops without a result can be resumed again.
- Messages during an active turn steer it unless the Factory is awaiting a reply. Mockup approval in chat resumes implementation; it never replaces explicit run approval. Question and reply text are not in the board RPC.

## Set up on Home

1. On your normal Pi Home server, configure Kaneo and map the repository in **Tasks**. The Home Kaneo account must be able to read workspace members, update task status, and assign tasks.
2. From **Settings → Plugins**, enable **Software Factory** and open its gear. Choose **Add repository**, select an accessible repo already mapped in Tasks, and choose its **Kaneo account**. No session is needed in Factory settings. Repos can use the same account, but must have distinct GitHub targets and Kaneo projects. If upgrading from the original single-repo setup, add that repo again with the same account and mapping to reuse its saved runs.
3. The repo must use a GitHub `origin` for fetch and push and have the same discoverable push workflow for the default branch and `software-factory/**` feature branches. Tags-only workflows are ignored; ambiguous filters or multiple applicable workflows stop setup. Configure Git and GitHub CLI access on Home. Use trusted repos and tasks: feature pushes run GitHub Actions before approval, so keep privileged secrets and deployments off unreviewed branch jobs.
4. Install the Pi pipeline extension in Home's Pi agent directory and approve the repo's real `.pi/pipeline.yaml` in Pi. The factory can't grant approvals or publish a change to the pipeline or GitHub Actions workflow itself. Use the pipeline extension with `affectedBase` and worktree-local opt-out support. Factory-owned worktrees skip after-agent runs without changing the approved config or disabling manual checks.

- If setup is blocked, the repository form identifies the check to fix. Workflow errors refer to the branch on GitHub, not unpushed local files. Reopen the form to rerun selection checks; after fixing a Save error, retry **Save**.
- To override the limit, stop the Home server and set a positive integer `workerLimit` on the repository entry in `<Pi agent directory>/pi-chat/software-factory/repositories.json`. Omit it for five. Restart Home to apply it; the change preserves saved runs and worktrees. The account settings UI does not edit this limit.
- The gear lists configured repos and lets you edit an idle repo’s account. **Remove from Factory** takes effect immediately for an idle repo and leaves Tasks mappings, saved runs, and worktrees intact. Active work, questions, and pending approvals block removal. Re-add the repo with the same configuration to see its saved runs again.

## Cancel or remove a run

- Open the run’s menu on Home or in its session transcript and choose **Cancel run**. This stops further dispatch for that run, requests a stop of its agent or local checks, and leaves other runs enabled. Unclaimed tasks in the queue are not Factory runs yet.
- An in-flight push is not interrupted. Factory checks whether its candidate reached the target branch before showing the cancellation outcome. It retries an unavailable remote without holding the worker once the push process settles. It does not revert commits or stop GitHub CI.
- **Cancelled** runs keep their session and worktree. They are not picked up again automatically, even if the Kaneo card goes back to Todo. Cancellation does not move or reassign the Kaneo card. Run history is currently hidden on Home; stored history and dispatch records are retained. Restarting a cancelled run creates a separate attempt for the same ticket and preserves the cancelled attempt.

## Publishing and recovery

- If another run holds the pipeline lock, Factory waits in **Local checks** for up to five minutes. **Retry local checks** resumes an eligible handoff using the saved candidate. An edited worktree or rewritten target history stops for inspection.
- Factory passes the first candidate's target base to Pi Pipeline. Later checks compare against the last successful candidate, including upstream commits and repairs. If that commit is unavailable or not an ancestor, the pipeline configuration changed, or a retry has no usable record, Factory requests a full local run.
- Pi Pipeline owns suite path rules, suite selection and its full-run fallback. Define shared inputs in `.pi/pipeline.yaml`; Factory no longer uses `target.sensitivePaths`. The board shows suites that ran, were reused from a previous pass, or were skipped as unaffected.
- Dragging the Kaneo card does not approve the run. Repairs must stay within the original task and reviewed files; if they need broader scope, Factory stops instead of reopening approval. The final push still checks the advertised base and must fast-forward.
- Factory serializes target pushes, not CI waits. It checks the feature branch still points at the green commit before publishing. A changed target base sends the worktree back through sync, local checks and feature branch CI. Factory does not overwrite feature-branch edits made on the remote.
- A same-scope repair keeps run approval but needs fresh checks. If automatic repairs stop, send a chat message to continue the same run, or rerun the GitHub job and use **Recheck CI** to watch the recorded SHA again without a new push. Done requires green CI on the exact commit published to the target.
- Once a run reaches Done, Factory automatically archives its saved session and closes it if open. Find the transcript under **Archived** in the session inbox. The run record, branch, and worktree are unchanged. If the session is busy or archiving fails, Factory retries without reverting Done. Cancelled and previously completed runs are not auto-archived.
- The server can continue with pi-make closed. A restart reuses the saved candidate, approval, and session; an interrupted agent turn stops for review. Disable Factory before restarting or changing its Kaneo dependency.
- New Factory checkouts live under `~/.worktrees/<repo>/software-factory/`. The folder and `software-factory/` branch use the ticket and title saved at claim time, plus a short task-specific suffix. Already-recorded checkouts stay where they are.
- Keep one configured coordinator per repo across servers. The Factory retains worktrees for review; a worktree is not an OS sandbox. Use trusted tasks and a narrowly scoped identity, and do not expose an unauthenticated Home server.
