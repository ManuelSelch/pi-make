# Clone repository

- **Revision:** 1 / Quick Open. **Status:** approved by the user in Pi Chat (“approved”), for this mockup revision only.
- **Goal:** Clone a Git URL on the active server and open an untouched session in the checkout. The project appears in the sidebar with that session; no separate project registry or agent turn.
- **Flow:** Quick Open → Clone repository… → review active server and proposed path → Clone and open. The destination is derived from the URL under the server's repo directory, not picked on the Mac.
- **Recovery:** Clone failure keeps the URL editable. Session failure identifies the retained checkout and offers Retry opening without re-cloning.
- **Review states:** Quick Open, Clone fails, Session fails after clone. Options switch between fake Homelab and This Mac; toolbar choices reset the preview interaction.
- **Scope:** Server, timing, filesystem, session creation, and Open folder are simulated. No real Git, credentials, worktrees, project settings, or sandbox provisioning. The existing Open folder action remains separate.
