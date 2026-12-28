import { describe, expect, it } from "vitest";
import { defaultPolicy, inspectTurn, proposalKind, reviewDecision, summarizeAnalysis, type AnalysisObservation } from "../insights-analysis.js";

const scope = { project: { id: "repo", label: "repo" }, worktree: { id: "branch", label: "branch" }, date: "2026-12-01", source: "file:///journal#L10" };
const observe = (session: string, id: string, data: Partial<AnalysisObservation>): AnalysisObservation => ({ ...scope, id, session: { id: session, label: session }, request: "", assistant: "", reply: "", matched: false, ...data });

describe("repository improvements", () => {
  it("separates first approval, revision, approval after revision, and open discussions", () => {
    const kind = proposalKind("Create a mockup of the worktree menu", "Mockup ready. Please approve this mockup before implementation.");
    expect(kind).toBe("UI controls and dialogs");
    if (!kind) throw new Error("Expected a detected mockup proposal");
    expect(proposalKind("Fix the build", "- **Changed:** Fixed it. Verified against the approved mockup.")).toBeUndefined();
    expect(proposalKind("approved", "Recorded approval. Mockup preview stopped; approved files preserved.")).toBeUndefined();
    expect(reviewDecision("yes", false)).toBe("other");
    expect(reviewDecision("approved", false)).toBe("approved");
    expect(reviewDecision("Looks good. Use variant 01." )).toBe("approved");
    expect(reviewDecision("Looks good, but remove the extra description.")).toBe("revision");
    expect(reviewDecision("What happens when I press Escape?")).toBe("question");
    expect(reviewDecision("Work on the assigned task in this worktree only. Implement and test.")).toBe("other");
    const events = [
      observe("a", "a1", { proposal: { id: "a", kind, decision: "question", revised: false } }),
      observe("a", "a2", { proposal: { id: "a", kind, decision: "approved", revised: false } }),
      observe("b", "b1", { proposal: { id: "b", kind, decision: "revision", revised: false } }),
      observe("b", "b2", { proposal: { id: "b", kind, decision: "approved", revised: true } }),
      observe("c", "c1", { proposal: { id: "c", kind, decision: "other", revised: false } }),
    ];
    expect(summarizeAnalysis(events, defaultPolicy).projects[0]?.approvals).toMatchObject([
      { feature: kind, direct: 0, afterDiscussion: 1, revisedAndApproved: 1, revisedNotApproved: 0, open: 1, observed: 3 },
    ]);
    expect(summarizeAnalysis(events.slice(1, 2), defaultPolicy).projects[0]?.approvals[0]?.afterDiscussion).toBe(0);
  });

  it("groups actionable patterns by distinct session, and doesn't confuse cost with completion", () => {
    const ui = { request: "Build a menu", assistant: "Mockup ready", reply: "Remove the shortcut hints and the command description" };
    const tool = { request: "Change the theme", assistant: "Tests passed", reply: "This took way too many tool calls. Why?" };
    expect(inspectTurn(tool, defaultPolicy)).toEqual(["tool-cost"]);
    const summary = summarizeAnalysis([observe("a", "1", ui), observe("a", "2", ui), observe("b", "3", ui), observe("c", "4", tool)], defaultPolicy);
    const row = summary.projects[0]?.improvements[0];
    expect(row).toMatchObject({ id: "compact-ui", sessions: 2, episodes: 3, kind: "Prompt" });
    expect(row?.evidence).toHaveLength(2);
    expect(summary.projects[0]?.improvements.map(item => item.id)).not.toContain("tool-cost");
  });

  it("checks explicit scope instead of treating any failure report as an unsupported claim", () => {
    const request = "Update README images";
    expect(inspectTurn({ request, assistant: "Capture and lint checks passed", reply: "local pipeline failed" }, defaultPolicy)).toEqual(["verification-scope"]);
    expect(inspectTurn({ request, assistant: "Local E2E passed. GitHub CI hasn’t run this fix yet.", reply: "CI failed" }, defaultPolicy)).toEqual([]);
    expect(inspectTurn({ request, assistant: "Build looks good", reply: "Why do failed builds take so long?" }, defaultPolicy)).toEqual([]);
    expect(inspectTurn({ request, assistant: "Build passed", reply: "Yes troubleshoot the failed E2E test" }, defaultPolicy)).toEqual([]);
    expect(inspectTurn({ request, assistant: "Build passed", reply: "E2E failed on CI 10h ago. Check" }, defaultPolicy)).toEqual([]);
    expect(inspectTurn({ request, assistant: "Done", reply: "Approved. Now also fix the 429 issue" }, defaultPolicy)).toEqual(["mixed-approval"]);
  });
});
