# Session Insights

- Enable **Session Insights** in **Settings → Plugins**, then open its Pi Make tab. The plugin ID and saved settings are unchanged.
- The overview compares two complete 30-day windows, excluding today. It counts saved user-role messages, deduplicates copied fork entries, and shows estimated replies after recorded agent actions. Unmatched prompts still count in daily volume. Recorded duration remains in Activity.
- **Review new episodes** previews the selected excerpts and the Jev provider, model, and rubric. Only approve if those excerpts may be sent; they are not automatically redacted. Closing the preview sends nothing. Reviewing runs on the host while the tab can be closed or changed.
- Outcome charts and recurring corrections describe reviewed episodes only. **Browse findings** opens a page with project, worktree, and session filters and links to the local evidence. No provider is needed to read the local charts or cached findings.
- Completed reviews and job status are saved outside the checkout in `$PI_CODING_AGENT_DIR/pi-chat/session-insights/<port>.sqlite` (default agent directory `~/.pi/agent`). `PI_CHAT_SESSION_INSIGHTS_DB` can point at an absolute host-owned path. Review identity includes the episode, submitted evidence, provider, model, and rubric. Raw excerpts and pending consent are not stored. Interrupted requests require a fresh approval before submitting again.
- Jev uses the existing Pi Session Analyzer checkout on the host and the configured **OpenRouter API key** (or `OPENROUTER_API_KEY`). `JEV_PROVIDER=typesafe` uses `TYPESAFE_API_KEY`. Local analysis does not require credentials or contact providers.

## Worktree review

- The **Worktree review** action preserves the earlier scan and top-ranked explanation workflow. It uses `plugin_review.py` from `$PI_CODING_AGENT_DIR/scripts/worktree-analysis/`, or the absolute admin override `PI_FOLLOW_UP_REVIEW_BRIDGE`.
- That bridge requires Python 3.10+ and Node 24+. It checks `/opt/homebrew/bin/python3`, `/usr/local/bin/python3`, and `/usr/bin/python3`, or uses the absolute `PI_FOLLOW_UP_REVIEW_PYTHON` override without fallback. Node is resolved beside the host executable or in system directories.
- Configure the separate **Explanation model** in plugin settings (an OpenRouter model supporting JSON output) or set `PI_FOLLOW_UP_MODEL` on the host. Worktree review ranks up to 40 approved excerpts with Jev and explains its top five via OpenRouter. Its results and manual marks remain scoped to the current view; the durable episode review is the dashboard flow above.
