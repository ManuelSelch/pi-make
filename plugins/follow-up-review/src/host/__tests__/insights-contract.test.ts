import { expect, test } from "vitest";
import { insightsContract } from "../../insights-contract.js";

const window = { start: "2026-03-02", end: "2026-03-31", daily: Array(30).fill(0) };
const overview = {
  generatedAt: 1, ruleVersion: "test", projects: [], current: window, previous: window,
  today: { date: "2026-04-01", count: 0 }, replies: [],
};

test("the ordinary local response is content-free and spans two complete windows", () => {
  const schema = insightsContract.methods.local.output;
  expect(schema.safeParse({ ok: true, value: overview }).success).toBe(true);
  expect(schema.safeParse({ ok: true, value: { ...overview, episodes: [] } }).success).toBe(false);
  expect(schema.safeParse({ ok: true, value: { ...overview, current: { ...window, daily: [1] } } }).success).toBe(false);
});

test("provider dispatch accepts only an opaque approval ID, not client-edited evidence", () => {
  const schema = insightsContract.methods.approve.input;
  const id = "d835079c-1422-42d7-be44-1be5ebd1062b";
  expect(schema.safeParse({ id }).success).toBe(true);
  expect(schema.safeParse({ id, evidence: [{ role: "user", text: "changed after consent" }] }).success).toBe(false);
});
