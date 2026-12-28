import { expect, test } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { openInsightsStore } from "../insights-store.js";
import { propose, transition, measure } from "../tracking.js";
import type { InvestigationDraft, Investigation } from "../../tracking-contract.js";
const label = (id: string) => ({ id, label: id });
const traces = ["a", "b"].map(id => ({ id: `trace:${id}`, session: label(id), worktree: label(id), project: label("app"), date: "2026-03-01", source: "file:///test", failed: true, tool: "edit", code: "ambiguous-edit" as const, detail: "PRIVATE_TRACE" }));
const attempt = (date: string, failed: boolean, project = "app") => ({ date, project, operation: "edit-short" as const, session: "a", id: date, failed });
const data = { observations: [], traces, attempts: [attempt("2026-03-01", true), attempt("2026-03-02", false)], start: "2026-03-01", end: "2026-03-30" };
const draft: InvestigationDraft = { id: "unique-anchors", title: "Use distinct anchors", summary: "Short anchors were ambiguous", change: "Include one neighboring line", counter: "Length alone is not uniqueness", evidence: traces.map(t => t.id), metric: { operation: "edit-short" }, targetPercent: 10, minimum: 2 };
const today = "2026-03-31";
const create = () => propose("app", draft, data, 2, today);
const move = (item: Investigation, action: "accept" | "implement" | "evaluate" | "reopen") => transition(item, { project: "app", id: item.id, revision: item.history.length, action, note: "Checked actual usage", outcome: "Effective" }, data, today);

test("requires independent scoped evidence and preserves only references, baseline and decision history", () => {
  expect(() => propose("other", draft, data, 2, today)).toThrow();
  expect(() => propose("app", { ...draft, evidence: ["trace:a", "trace:a"] }, data, 2, today)).toThrow();
  const item = create();
  expect(JSON.stringify(item)).not.toContain("PRIVATE_TRACE");
  expect(item.baseline).toMatchObject({ failures: 1, events: 2 });
  expect(() => move(item, "implement")).toThrow();
  const accepted = move(item, "accept");
  expect(accepted.implemented).toBeUndefined();
  const active = move(accepted, "implement");
  expect(() => move(active, "evaluate")).toThrow();
  const after = { ...data, end: "2026-04-03", attempts: [attempt(today, true), attempt("2026-04-01", true, "other"), attempt("2026-04-02", false), attempt("2026-04-03", false)] };
  expect(measure(active, after)).toMatchObject({ failures: 0, events: 2 });
  const done = transition(active, { project: "app", id: item.id, revision: 3, action: "evaluate", outcome: "Effective", note: "Both calls succeeded" }, after, "2026-04-04");
  expect(measure(done, data)).toMatchObject({ events: 2 });
  expect(move(done, "reopen").stage).toBe("Tracking");
});

test("manual evaluation stays open without evidence and preserves a frozen result and history", () => {
  const item = propose("app", { ...draft, metric: { manual: "Repeated dismissal controls", events: 8, failures: 4 } }, data, 2, today);
  const active = move(move(item, "accept"), "implement");
  const input = { project: "app", id: item.id, revision: 3, action: "evaluate" as const, note: "Counted comparable dialogs", observed: { events: 2, failures: 1 } };
  expect(() => transition(active, { ...input, outcome: "Effective" }, data, today)).toThrow("Target not met");
  const waiting = transition(active, { ...input, outcome: "Insufficient evidence" }, data, today);
  expect(waiting.stage).toBe("Tracking");
  const done = transition(waiting, { ...input, revision: 4, outcome: "Ineffective" }, data, today);
  expect(done.history.at(-1)?.snapshot).toMatchObject(input.observed);
  expect(done.history).toHaveLength(5);
});

test("saved proposals survive reopening and cannot be overwritten by stale decisions", () => {
  const dir = mkdtempSync(join(process.cwd(), ".insights-test-"));
  const path = join(dir, "tracking.sqlite");
  let db = openInsightsStore(path);
  try {
    const item = create();
    db.tracking.save(item, 0);
    expect(() => db.tracking.save(item, 0)).toThrow();
    db.tracking.save(move(item, "accept"), 1);
    db.close(); db = openInsightsStore(path);
    expect(db.tracking.list(null)[0]?.stage).toBe("Accepted");
    expect(db.tracking.list("other")).toEqual([]);
    expect(() => db.tracking.save(move(item, "accept"), 1)).toThrow();
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
