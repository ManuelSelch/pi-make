import { expect, test } from "vitest";
import { defaultPolicy, type AnalysisObservation } from "../insights-analysis.js";
import { buildEngine, type EngineInput } from "../insights-engine.js";
import { diagnostic, operation, type Trace } from "../insights-traces.js";

const label = (id: string) => ({ id, label: id });
const turn = (id: string, project = "app", reply = "local pipeline failed"): AnalysisObservation => ({
  id, date: `2026-04-${id.padStart(2, "0")}`, project: label(project), worktree: label(`branch-${id}`), session: label(`session-${id}`),
  source: `file:///example#L${id}`, request: "Fix the view", assistant: "Focused checks passed", reply, matched: true,
});
const trace = (id: string, project = "app"): Trace => ({ ...turn(id, project), tool: "codemode", code: "pipeline-json", detail: "Bad control character", failed: true });
const run = (options: Partial<EngineInput>) => buildEngine({ observations: [], traces: [], attempts: [], findings: [], policy: () => defaultPolicy, scope: null, end: "2026-04-15", ...options });

test("requires actual failure and the right operation, not a quoted diagnostic or a merge rehearsal", () => {
  const error = "Script error:\nSyntaxError: Bad control character in string literal in JSON at position 42";
  expect(diagnostic("codemode", error, false, "pipeline-json")).toEqual([]);
  expect(diagnostic("codemode", error, true, undefined)).toEqual([]);
  expect(diagnostic("codemode", error, true, "pipeline-json")[0]?.code).toBe("pipeline-json");
  const clash = "CONFLICT (content): Merge conflict in docs/features/scheduling.md";
  expect(diagnostic("bash", clash, true, undefined)).toEqual([]);
  expect(operation("bash", { command: "git merge-tree --write-tree HEAD main" })).toBeUndefined();
  expect(operation("codemode", { code: "JSON.parse(await tools.pipeline_status({})); await tools.read({})" })).toBeUndefined();
  const op = operation("bash", { command: "git merge --no-commit main; git status" });
  expect(diagnostic("bash", clash, false, op)[0]?.code).toBe("merge");
  expect(diagnostic("bash", clash, true, "merge")[0]?.detail).toBe("docs/features/scheduling.md");
  expect(diagnostic("pipeline_run", "tests: failed (exit 1)", true, undefined)).toEqual([]);
});

test("groups shared friction once, counts sessions rather than retries and suppresses weak signals", () => {
  const events = [trace("1"), trace("2"), trace("3", "other"), trace("4", "other")];
  const attempts = Array.from({ length: 6 }, (_, index) => ({ id: String(index), project: "app", session: String(index), date: "2026-04-04", operation: "pipeline-json" as const, failed: true }));
  const report = run({ traces: [...events, { ...events[0]!, id: "retry" }], attempts: [...attempts,
    ...attempts.map(row => ({ ...row, operation: "pipeline-direct" as const, failed: false }))] });
  expect(report.cards[0]?.item.user).toContain("6/6");
  expect(report.cards[0]?.item.user).toContain("0/6");
  expect(report.cards).toHaveLength(1);
  expect(report.cards[0]?.item).toMatchObject({ sessions: 4, episodes: 5 });
  expect(report.cards[0]?.item.checked).toContain("2 projects");
  expect(run({ traces: [events[0]!, { ...events[0]!, id: "retry" }] }).cards).toEqual([]);
  expect(run({ traces: events, end: "2026-05-01" }).cards).toEqual([]);
  expect(run({ observations: [turn("1"), turn("2"), turn("3")] }).cards).toEqual([]);
});

test("flags repeated verification disagreements for classifier review, not agent blame", () => {
  const observations = [turn("1"), turn("2"), turn("3", "other")];
  const findings = observations.map(({ id }) => ({ id, outcome: "Other correction" as const, pattern: "Unsupported completion claim" }));
  const report = run({ observations, findings });
  expect(report.cards.map(card => card.item.kind)).toEqual(["Classifier"]);
  expect(report.leads).toEqual([]);
  expect(run({ observations, findings, scope: "app" }).cards).toEqual([]);
});

test("joins saved verdicts to independent matching turns without turning labels into automatic advice", () => {
  const observations = [turn("1", "app", "The calendar picker is still broken"), turn("2", "app", "The calendar picker is still broken"), turn("3", "app", "The calendar picker is still broken")];
  const report = run({ observations, findings: [{ id: "1", outcome: "Other correction", pattern: "Abstraction or intent mismatch" }] });
  expect(report.cards).toEqual([]);
  expect(report.leads.some(item => item.sessions === 3 && item.reviewed === 1 && item.examples.some(row => row.jev?.outcome === "Other correction"))).toBe(true);
  expect(report.coverage.reviewed).toBe(1);
});
