# Factory on Home

- Revision 4, `home-tab` (workflow graph), approved by the user in chat after reviewing task-specific branches. `cards` remains an unapproved comparison.
- Home keeps its activity tab. Factory is a sibling tab, available without a repository session. The existing repo-side Factory panel is unchanged.
- One lane per active task; attention lanes come first. Blue marks work in progress without a worker label. Review and retry are icon actions; the lane uses plain text only for exceptions that need context.
- Show a branch only in the lane of a task that took it. A CI repair is seeded; requesting changes in the review dialog adds a branch to that task. Queued and recent tasks stay in compact lists.
- Cards are retained for comparison. Both variants identify the repository and combine repository and status filters.
- Preserve the existing review, session, and retry paths. Home routes each action to the owning repo/run; approval still requires reviewing the specific candidate and base. Partial outages leave other repositories usable.
- Narrow panes wrap row actions and filters; the graph can scroll horizontally. Fake data and simulated handoffs only; no setup, persistence, real sessions, or pushes. Toolbar states reset local interaction.
