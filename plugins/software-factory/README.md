# Software Factory

- An opt-in Pi Server plugin and read-only queue/progress board with one human approval gate. One repository, one worker, direct to the GitHub default branch. No PRs.
- Assign a Kaneo Todo to the selected factory account. The Factory starts a Pi session in a task worktree, integrates the candidate, runs the approved local Pi pipeline, and pauses for review. A green local run does not publish.
- **Review changes** shows the checked commit and target. **Approve push** authorizes only that SHA and base. **Request changes** sends feedback back to the same Pi session. A changed candidate or remote base requires fresh checks and approval.
- A question moves the task to Kaneo **In review** and releases the worker; use the Factory session icon to read and answer it. Question text is not in the board RPC.

## Set up on Home

1. On your normal Pi Home server, configure Kaneo and map the repository in **Tasks**. The Home Kaneo account must be able to read workspace members, update task status, and assign tasks.
2. Open a session for the mapped repo. In **Settings → Plugins**, enable **Software Factory** and use its gear to choose the dedicated **Kaneo account**. That is the only Factory setting; the server stores it internally.
3. The repo must use a GitHub `origin` for fetch and push and have one discoverable push workflow for the default branch. Tags-only workflows are ignored; ambiguous branch filters, path-filtered push workflows, or multiple applicable workflows stop setup instead of guessing. Configure normal Git and GitHub CLI access on Home.
4. Install the Pi pipeline extension in Home's Pi agent directory and approve the repo's real `.pi/pipeline.yaml` in Pi. The factory can't grant approvals or publish a change to the pipeline or GitHub Actions workflow itself. Use the pipeline extension with worktree-local opt-out support. Factory-owned worktrees skip after-agent runs without changing the approved config or disabling manual checks.

## Publishing and recovery

- If another run is using the worktree, Factory waits in **Local checks** for up to five minutes. **Retry local checks** resumes an eligible pre-push handoff using the saved candidate, re-merging if main moved. An edited worktree stops for inspection. Passing checks still requires fresh push approval.
- Review commits in pi-make; dragging the Kaneo card does not approve a push. The final normal Git push checks the advertised remote base against the approval and must fast-forward.
- CI red means the commit is already on the remote branch. Every repair also requires fresh approval. Done requires green push CI on the exact commit.
- The server can continue with pi-make closed. A restart reuses the saved candidate, approval, and session; an interrupted agent turn stops for review. Disable Factory before restarting or changing its Kaneo dependency.
- New Factory checkouts live under `~/.worktrees/<repo>/software-factory/`. The folder and `software-factory/` branch use the ticket and title saved at claim time, plus a short task-specific suffix. Already-recorded checkouts stay where they are.
- Keep one configured coordinator per repo. The Factory retains worktrees for review; a worktree is not an OS sandbox. Use trusted tasks and a narrowly scoped identity, and do not expose an unauthenticated Home server.
