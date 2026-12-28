import { expect, test } from "vitest";
import { investigate, type InvestigationData } from "../insights-investigation.js";
import type { AnalysisObservation } from "../insights-analysis.js";

const label = (id: string) => ({ id, label: id });
function row(id: string, reply: string, session = id): AnalysisObservation {
  return { id, date: "2026-04-04", project: label("app"), worktree: label("tree"), session: label(session), request: "Build a date picker", assistant: "Preview ready", reply, matched: true, source: "file:///test" };
}
const data: InvestigationData = { start: "2026-04-01", end: "2026-04-30", attempts: [], traces: [], findings: [], observations: [] };

test("context uses explicit ancestry, not adjacent siblings or another session", () => {
  const observations = [row("parent", "Build a date picker", "s"), row("sibling", "secret", "s"), { ...row("hit", "Still broken", "s"), parentEpisode: "parent" }, { ...row("child", "Approved", "s"), parentEpisode: "hit" }, { ...row("foreign", "secret"), parentEpisode: "hit" }];
  const result = investigate({ ...data, observations }, "investigate", { episode: "hit" });
  expect(result).toMatchObject({ examples: [{ before: { id: "parent" }, after: [{ id: "child" }] }] });
  expect(JSON.stringify(result)).not.toContain("secret");
  expect(() => investigate(data, "investigate", { episode: "missing" })).toThrow(/scope/);
});

test("finds consecutive feedback without assigning it a fabricated response or counting it as a new control", () => {
  const observations = [row("first", "Shorten this", "s"), { ...row("next", "Remove Cancel as well", "s"), assistant: "", parentEpisode: "first" }, { ...row("unrelated", "Remove Cancel"), assistant: "" }];
  const query = { terms: ["remove cancel"] };
  expect(investigate({ ...data, observations }, "investigate", query)).toMatchObject({ sessions: 1, examples: [{ id: "next", assistant: "", consecutiveFeedback: true, before: { id: "first" } }] });
  expect(investigate({ ...data, observations }, "compare", query)).toMatchObject({ sessions: 0 });
});

test("compares independent sessions on task context, never counts silence or unclear Jev as success", () => {
  const observations = [row("a", "Still broken"), row("b", "Approved"), row("c", "No idea"), row("d", "Approved", "a"), { ...row("e", "Approved"), request: "Another job" }, row("f", "Approved, but still broken")];
  const input = { ...data, observations, findings: [{ id: "c", outcome: "No clear finding" as const, pattern: null }] };
  expect(investigate(input, "compare", { terms: ["date picker"] })).toMatchObject({ revision: { sessions: 2 }, acceptance: { sessions: 1 }, uncertain: { sessions: 1 } });
  expect(investigate(input, "timeline", { terms: ["date picker"] })).toMatchObject({ periods: [{ sessions: 4, events: 5 }, {events:0}, {events:0}, {events:0}, {events:0}] });
});

test("tool comparisons use paired sessions and count all failures, including zero-exposure periods", () => {
  const attempts = ["pipeline-json", "pipeline-direct", "pipeline-json"].map((operation, i) => ({ operation, project: "app", session: i === 2 ? "unpaired" : "s", id: String(i), date: "2026-04-01", failed: i !== 1 })) as InvestigationData["attempts"];
  attempts[0]!.diagnostic = "pipeline-json";
  const input = { ...data, attempts };
  expect(investigate(input, "compare", { operation: "pipeline-json" })).toMatchObject({ pairedSessions: 1, target: { events: 1, failures: 1, errors: { "pipeline-json": 1 } }, alternative: { events: 1, failures: 0 } });
  expect(investigate(input, "timeline", { operation: "pipeline-json" })).toMatchObject({ periods: [{ events: 2, failures: 2 }, {events:0}, {events:0}, {events:0}, {events:0}] });
});
