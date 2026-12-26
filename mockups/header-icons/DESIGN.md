# Header icons

- Revision 5: Variant D (Panel focus) approved. Other variants remain unapproved.
- Approval: user replied “approved” in chat to the revision 5 review. Reference source: this folder’s revision 5 mockup.
- Implementation adjustment approved in chat: keep Expand in the workspace header as before. Once that header is hidden, Restore split view remains in the panel toolbar.
- Keep Sessions, Later, Archive, Close view, Toggle side panel, and Expand/Restore. Move the status indicator and Close view beside the session title in all proposals.
- A: Show/Hide stays in the same header slot in all three layouts, highlighted whenever the panel is visible. Hiding from expanded returns to chat; reopening starts in split view. Expand/Restore lives in the Files/Previews toolbar.
- B: Keep both controls in the global header. Use a horizontal expansion arrow and a split-layout glyph instead of fullscreen corners.
- C: Keep both controls in the global header. Replace the expand icon with “Panel only”, then “Split view” when expanded.
- D: Expand panel hides the workspace header and chat. The panel toolbar uses icons with accessible names: folder for Files, globe for Previews, a leftward arrow for Expand, and columns for Restore split view. Returning to split view restores chat and all workspace actions. Session actions and direct hide are unavailable until returning to split view.
- Current layout is the baseline. All variants support hidden, split, and expanded starting states. Narrow layouts stack the panel below chat.
- Local fake session and panel state only. Close, Later and Archive show distinct outcomes with a reset; no dialogs, persistence, real files, or live sessions.
