# Hide folders in Quick Open

- **Revision:** 3 / row-menu / approved.
- Keep existing discovery. **Hide folder** in the row menu takes effect immediately, with a short inline status and no confirmation popup.
- Folder rows omit paths. Internally, hiding one folder does not hide other folders with the same name.
- Match the current server operation: hide the folder and its saved sessions from the catalogue without deleting anything. Restore by explicitly opening the path again.
- Missing folders remain listed until hidden. Bulk cleanup, an archive inventory, and worktree actions are out of scope.
- Fake data and local state only. The Open folder dialog simulates picking a path. Reloading or changing review state resets the mockup.
- **Approval:** User approved revision 3 (`hide-folders` / `row-menu`) and explicitly requested implementation.
