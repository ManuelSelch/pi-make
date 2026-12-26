# Pi Make for macOS

## Install or upgrade

- From a trusted checkout with Node/npm and Apple Command Line Tools, run `npm run desktop:install`. Open `/Applications/Pi Make.app` or add it to the Dock. Keep the checkout: the app uses it for rebuilds.
- To install without `sudo` if `/Applications` isn’t writable, run `PI_CHAT_APPLICATIONS_DIR="$HOME/Applications" npm run desktop:install`.
- **Upgrading:** Stop the managed server, quit the app, and rerun the installer from the same checkout path and port. It rebuilds if the saved build still uses the old package path. Check your sessions before removing any older app bundle; leave the session and state directories in place.

## Run and update

- Closing the window or quitting leaves the server and active runs going. Use **Pi → Stop Server** to stop the managed server.
- Escape still reaches popups and editors. The workspace window silently ignores plain Escape if it goes unhandled; macOS sound settings are unchanged.
- Use **Pi → Reload UI** for frontend changes without stopping active runs, or **Pi → Rebuild & Restart** for server changes. For native shell changes, quit and rerun the installer.
- If a rebuild fails, use **View Build Log**. For startup errors, choose **Open Log File**, or see **Settings → Server** while the app is open.
- For an isolated test install, run `bash packages/pi-make/desktop/install.sh 18788` and open the printed bundle.
- See [desktop plugin settings](desktop-plugin-settings.md) for plugin configuration and [plugin development](../../../docs/plugin-development.md#rebuild-a-bundled-plugin-while-chat-is-running) for rebuilding one plugin.

## Develop the frontend in the desktop window

- From a trusted Pi Make worktree, install dependencies and run `npm run build:packages` once. Then run `npm run dev:worktree -w pi-make`. This starts only Vite; don't start a second backend. For a nondefault desktop port, prefix the command with `PI_CHAT_PORT=<port>`.
- In **Pi → Use Worktree Frontend…**, choose the running worktree by branch and URL, then select **Trust and Use**. You can also paste the printed URL manually, for example if Vite was started with `PI_CHAT_DESKTOP_FRONTEND=manual` to skip registration.
- Only approve a worktree you trust. Its frontend runs with access to the existing Pi Make server and the desktop bridge. The app checks the exact loopback frontend, its bridge version, and the identity and protocol of the backend before switching. If an older saved server build cannot be verified after upgrading the app, use **Rebuild & Restart** once.
- Vite hot-reloads app edits. Switching or restoring reloads the window and resumes the conversation without restarting the server. Save any unsent text first; browser-local preferences are separate for each frontend origin.
- **Pi → Restore Bundled Frontend** works even if Vite stops. The window keeps the last page and offers **Retry** for the same worktree. A desktop launch, **Reload UI**, or a successful server restart returns to the bundled frontend.
- [Vite registration](../src/shared/node/desktop-frontend-vite.ts) advertises the actual listening port to the [desktop picker](../desktop/lifecycle/ui/WorktreeFrontendPicker.swift). The [desktop runtime checks live registrations](../desktop/lifecycle/infra/WorktreeFrontends.swift) rather than scanning ports.
