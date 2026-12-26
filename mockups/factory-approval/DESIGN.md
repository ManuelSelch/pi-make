# Factory approval and Home setup

- **Review:** revision 1, `factory-approval / direct`, approved by “approved. implement”. The previous approved Factory design is preserved.
- **Approval:** Add one dot between Local checks and Push. Waiting runs appear in Needs attention and free the worker. **Review changes** opens the exact candidate diff and target; **Approve push** and **Request changes** are distinct actions.
- **Home setup:** Settings → Plugins → Software Factory has one editable value, the Kaneo account. The selected repo and branch are read-only context. No token, CI, or filesystem settings in the form.
- **Preview states:** Awaiting approval, plugin settings, and main advanced. Approving simulates checking CI; requesting changes simulates returning to the same session. Opening **Main advanced** shows why the old approval no longer applies.
- **Limits:** Read-only fake data and local interactions. It never writes to Git or Kaneo. Switching toolbar states resets interactions.
- **Behavior:** [Runtime and acceptance draft](LOOP.md).
