# Session Insights tracking
- `insights-tracking`, overview r1, approved in chat: “approved. implement”. Saved investigations first; keep project filtering, shared approvals, local activity, findings, existing recommendation feedback and Jev consent.
- Agent submits scoped evidence, counterevidence, action, baseline and target. Copy investigation prompt for the current agent; no implicit model call.
- Accept is a decision, not a code change. Record implementation separately. Compare the same metric after that date; allow manual assessment with notes, never count missing observations as success.
- Simulated counts and history, in-memory transitions. Production should retain scoped records and event history beyond the rolling evidence window, not raw excerpts. Narrow layouts wrap and scroll.
