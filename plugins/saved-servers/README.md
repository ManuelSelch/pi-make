# Saved Servers

- Browser-only feature plugin. **Quick Open → Switch server…** opens the picker. It stores names and origins in this workspace's browser/app storage and delegates connection changes to Pi Make.
- In the picker, use ↑/↓ to move focus between servers and **Add server…**, and Enter to activate the focused button. Moving focus does not change the connection.
- Use the pencil or trash icon next to a saved server to rename it or confirm deletion inline. Deleting the connected server removes its saved entry without disconnecting.
- The active connection, draft warning, reset to the original workspace, and WebSocket origin checks are independent of this plugin. The picker can return to the original workspace server; when the plugin is disabled, use **Settings → Server**. Disabling it does not stop any sessions.
- See [remote setup](../../packages/pi-make/docs/configuration.md#saved-servers) for VPN addresses and allowed browser origins.

<img src="../../packages/pi-make/docs/images/showcase/saved-servers.png" alt="Switch server picker showing This Mac as active and two saved servers" width="440">
