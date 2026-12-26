# Worktree frontend

- **Revision:** 8, native Pi menu. **Status:** approved by the requester in chat (“approved. implement”), for page `worktree-frontend`, variant `native`, revision 8.
- **Goal:** See worktree UI edits in the current Mac window without replacing the running backend.
- **Entry:** Pi → Use Worktree Frontend… lists running frontends by branch and loopback URL. Manual URL entry remains available for unregistered frontends. Selecting a result does not switch until Trust and Use is confirmed. Validation stays inline.
- **Active:** A slim desktop-owned bar shows only the chosen branch. A connected manual URL without a known branch has no bar. Restore Bundled Frontend remains in the native Pi menu. Reload UI and Rebuild & Restart remain separate existing actions.
- **Recovery:** An unreachable server leaves the last loaded page visible with Retry. Restore is available from the Pi menu only. An incompatible frontend is rejected before switching.
- **Simulated:** Discovery, branch labels, native chrome, validation, connection, retry, and the unchanged running session. No server, bridge, build, persistent state, or actual HMR. In the workspace toolbar, state changes reset local interactions.
- **Review:** Verify that entry, active-source visibility, and fallback are clear during a run. Native keyboard behavior and exact platform appearance are not verified here.
