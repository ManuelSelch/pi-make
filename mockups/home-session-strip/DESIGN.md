# Pi Make Home: Sessions above Factory

- **Revision:** 2, `session-strip` approved in chat after “remove the history for now.” The previous approved Factory desk remains intact.
- **Layout:** Put a compact **Sessions** inbox above Factory. Open the highest-priority nonempty group by default and show up to three rows; the other groups are reachable by their counts. Omit the strip if no independent sessions remain.
- **One place per session:** Remove a session from this Home strip only while an active Factory run links to that exact session and can open it. Never match by title, ticket text, or repository. A map filter does not change ownership. If the run finishes or its link cannot be confirmed, ordinary session rules apply. This does not archive sessions or change the full inbox.
- **Scope:** Hide the Run history card and its filter. Per review, Done is an output arrow from Push / CI, not a station or count. Persisted runs and backend history behavior are unchanged. Fake ownership uses session IDs; production rules must account for reopened sessions and unavailable Factory data.
- **Review:** In the mixed state, “Review the release notes draft” appears in Sessions. PIC-38 appears in Factory, not also under Ready. Check the Factory-only state for a clean Home without an empty Sessions card. Toolbar changes reset local interactions.
