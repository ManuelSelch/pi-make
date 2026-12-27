# Factory repository settings

- Revision 3, `plugin-settings`, approved in chat, including immediate removal. Account selection stays per repository, with no global default.
- The existing Software Factory gear opens the list with no session selected. Add a repo from the server’s Tasks mappings; show the Kaneo project and verified target when selecting it. Choose a worker account and save without leaving the modal.
- Edit existing accounts in place. Busy repositories still appear but cannot be reconfigured or removed; adding another repo remains available.
- Remove an idle repo immediately with its row action; no confirmation. Show a short status message on success. It stops appearing in enabled settings and becomes available to add again. Keep its Tasks mapping, run history, and worktrees. Removal is blocked during active work or an unresolved approval.
- First-use, populated and missing-mapping states. Fake data only; toolbar state changes reset local interactions.
