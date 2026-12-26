# Software Factory

- An opt-in Pi Server plugin and read-only pi-make **Factory** tab. One repository, one worker, direct to main.
- Assign a Kaneo Todo to the configured factory account. The server creates a task worktree and Pi session, integrates against current main, runs the approved local Pi pipeline, pushes normally, and waits for GitHub Actions on that exact SHA. It never uses PRs or force-pushes.
- A red local check, merge conflict, or red main CI sends a bounded repair back to the same session. A question moves the task to Kaneo **In review** and releases the worker; use the Factory session icon to read and answer it. The question text is not in the board RPC.
- CI red means the commit is already on main. If repairs are exhausted, the task stays in review rather than being marked Done.

## Configure

1. Set `PI_FACTORY_CONFIG` in the Pi Server process to the absolute path of a private JSON file. Use [the example](config.example.json). Put the Kaneo API token in the configured private token file; do not put it in repo content or browser settings.
2. On the server, configure the Git remote, Git credentials, GitHub CLI access and a push-triggered workflow on the target branch. Set `pipelineModule` to the installed Pi pipeline extension's `core/pipeline.ts` (or its compiled module exporting `Pipeline`). Approve the repo's real `.pi/pipeline.yaml` in Pi first; the factory cannot grant approvals. Use a single local pipeline runner so after-agent runs don't contend with the factory.
3. Enable **Software Factory** in the bundled plugins and restart if the environment changed. For direct server embeddings use the exported catalog host entry with the server's plugin catalog. Open a session in the configured repo or one of its worktrees to view **Factory**.
4. Use only one configured coordinator per repo. Keep state and factory worktrees outside the primary checkout. The MVP retains worktrees for review and does not distribute locks across hosts.

## Trust boundary

- Enable only in an explicitly trusted repo and runtime with a narrowly scoped identity. Model tool permissions and isolation come from the deployment: a Git worktree is not a security sandbox, and Pi sessions running as the same OS user can access that user's files and credentials. Do not run untrusted tasks on a credentialed shared host.
- A restart reconciles a candidate already on main before trying a push again. Interrupted agent turns stop for review. The board keeps a short recent list; recorded runs prevent silent redispatch of the same ticket.
