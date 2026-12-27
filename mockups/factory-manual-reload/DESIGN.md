# Factory manual reload

- **Revision 1:** approved for implementation in chat; workflow toolbar.
- Add an icon-only reload action next to the repository filter. Default to the only repository if there is just one; with several, select a specific repository to enable the action.
- One click scans that repository and starts eligible work up to its worker limit. Leftover tasks wait for another click. No queue scan or idle setup retry in the background. Existing runs continue automatically.
- The mockup uses fake tasks, a sample worker limit of two, and a simulated rate-limit error. No requests are sent.
