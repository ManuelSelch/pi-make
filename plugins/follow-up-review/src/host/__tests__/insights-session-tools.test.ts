import { expect, test, vi } from "vitest";
import { createInsightsSessionTools } from "../insights-session-tools.js";
import type { createInsightsHost } from "../insights-host.js";
import { auditSample, evaluatePolicy, splitFor } from "../insights-evaluation.js";
import { defaultPolicy, type AnalysisObservation } from "../insights-analysis.js";

const result = <T>(value: T) => ({ ok: true as const, value });

test("keeps agent audits scoped unless interactive cross-repository access is confirmed", async () => {
  const audit = vi.fn().mockResolvedValue({});
  const host = { projectFor: async () => "app", audit } as unknown as ReturnType<typeof createInsightsHost>;
  const registerTool = vi.fn();
  createInsightsSessionTools(host)({ registerTool });
  const { execute } = registerTool.mock.calls.find(([tool]) => tool.name === "session_insights")![0];
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const run = (allProjects: boolean, hasUI = true) => execute("id", { action: "audit", allProjects }, undefined, undefined, { cwd: "/app", hasUI, ui: { confirm } });
  await run(false);
  await run(true, false);
  await run(true);
  expect(audit.mock.calls).toEqual([["app", 1, 4]]);
  await run(true);
  expect(audit).toHaveBeenLastCalledWith(null, 1, 4);
});

test("investigation actions use the host repository and require consent before widening scope", async () => {
  const investigate = vi.fn().mockResolvedValue({});
  const host = { projectFor: async () => "app", investigate } as unknown as ReturnType<typeof createInsightsHost>;
  const registerTool = vi.fn();
  createInsightsSessionTools(host)({ registerTool });
  const { execute } = registerTool.mock.calls.find(([tool]) => tool.name === "session_insights")![0];
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const run = (args: object) => execute("id", args, undefined, undefined, { cwd: "/app", hasUI: true, ui: { confirm } });
  await run({ action: "investigate", episode: "a" });
  await run({ action: "timeline", operation: "edit-short", allProjects: true });
  await run({ action: "compare", query: { terms: ["dialog"] }, allProjects: true });
  expect(investigate.mock.calls).toEqual([["app", "investigate", { episode: "a" }], [null, "compare", { terms: ["dialog"] }]]);
  await expect(run({ action: "compare", query: { terms: ["dialog"] }, operation: "edit-short" })).rejects.toThrow("Choose one");
});

test("confirms exact scoped evidence before the tool can submit", async () => {
  const preview = { id: "pending", model: { provider: "example", model: "model", rubric: "rubric" },
    episodes: [{ date: "2026-04-04", evidence: [{ role: "user", text: "  exact excerpt\nnot flattened" }] }] };
  const handlers = { prepare: vi.fn().mockResolvedValue(result(preview)), approve: vi.fn().mockResolvedValue(result({ status: "running" })), cancel: vi.fn().mockResolvedValue(result(null)) };
  const host = { projectFor: vi.fn().mockResolvedValue("canonical-repo"), handlers } as unknown as ReturnType<typeof createInsightsHost>;
  const registerTool = vi.fn();
  createInsightsSessionTools(host)({ registerTool });
  const { execute } = registerTool.mock.calls.find(([tool]) => tool.name === "session_insights_review")![0];
  const confirm = vi.fn(async (_title: string, body: string) => {
    expect(body).toContain("example / model / rubric");
    expect(body).toContain("  exact excerpt\nnot flattened");
    expect(handlers.approve).not.toHaveBeenCalled();
    return false;
  });
  const ctx = { cwd: "/linked", hasUI: true, ui: { confirm } };
  await execute("id", { limit: 3 }, undefined, undefined, ctx);
  expect(host.projectFor).toHaveBeenCalledWith("/linked");
  expect(handlers.prepare).toHaveBeenCalledWith({ project: "canonical-repo", limit: 3 });
  expect(handlers.approve).not.toHaveBeenCalled();
  expect(handlers.cancel).toHaveBeenCalledWith({ id: "pending" });
  handlers.cancel.mockClear();
  confirm.mockResolvedValueOnce(true);
  await execute("id", { episodes: ["target"] }, undefined, undefined, ctx);
  expect(handlers.prepare).toHaveBeenLastCalledWith({ project: "canonical-repo", limit: 1, episodes: ["target"] });
  expect(handlers.approve).toHaveBeenCalledOnce();
  expect(handlers.cancel).not.toHaveBeenCalled();
  handlers.prepare.mockClear();
  await expect(execute("id", {}, undefined, undefined, { ...ctx, hasUI: false })).rejects.toThrow("confirm the excerpts");
  expect(handlers.prepare).not.toHaveBeenCalled();
});

test("compares a patch to independently labeled turns without crossing session splits", () => {
  const label = { id: "repo", label: "repo" };
  const ids = Array.from({ length: 60 }, (_, i) => `session-${i}`);
  const selected = ids.filter(id => splitFor(id) === "holdout").slice(0, 3);
  expect(selected).toHaveLength(3);
  const base = { project: label, worktree: label, date: "2026-04-04", source: "file:///journal#L10", request: "Build a menu", assistant: "Mockup ready" };
  const [yes, no, other] = [
    { ...base, id: "hit", session: { ...label, id: selected[0]! }, reply: "Drop the fluff", matched: true },
    { ...base, id: "control", session: { ...label, id: selected[1]! }, reply: "Looks good", matched: false },
    { ...base, id: "similar", session: { ...label, id: selected[2]! }, reply: "Drop the fluff from the CPU report", matched: false },
  ] as const satisfies readonly AnalysisObservation[];
  expect(auditSample([yes, no, other, { ...yes, id: "copy" }], "holdout", 3)).toHaveLength(3);
  const input = { split: "holdout" as const, proposal: { phrases: { "compact-ui": ["drop the fluff"] } },
    labels: [{ id: yes.id, expected: ["compact-ui" as const] }, { id: no.id, expected: [] }, { id: other.id, expected: [] }] };
  expect(evaluatePolicy([yes, no, other], defaultPolicy, input)).toMatchObject({ improved: 1, regressions: 1, beforeCorrect: 2, afterCorrect: 2, sessions: 3 });
  expect(evaluatePolicy([yes], defaultPolicy, { ...input, labels: [input.labels[0]!], proposal: { phrases: { "compact-ui": [".*.*"] } } }).afterCorrect).toBe(0);
  expect(() => evaluatePolicy([yes, no, other], defaultPolicy, { ...input, split: "development" })).toThrow("this project and split");
});
