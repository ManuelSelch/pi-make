import { afterEach, expect, test, vi } from "vitest";
import { createInsightsHost, insightsStatePath } from "../insights-host.js";

const dependencies = vi.hoisted(() => ({ scan: vi.fn(), createReview: vi.fn(), createJev: vi.fn() }));
vi.mock("../insights-local.js", () => ({ createInsightsSource: () => ({ scan: dependencies.scan }) }));
vi.mock("../insights-review.js", () => ({ createInsightsReview: dependencies.createReview }));
vi.mock("../insights-jev.js", () => ({ createInsightsJev: dependencies.createJev }));
afterEach(() => vi.resetAllMocks());

test("local activity neither opens the review store nor requires Jev", async () => {
  const overview = { generatedAt: 123 };
  dependencies.scan.mockResolvedValue({ overview });
  dependencies.createReview.mockImplementation(() => { throw new Error("locked or unavailable"); });
  const host = createInsightsHost();
  await expect(host.handlers.local({ project: null, refresh: true })).resolves.toEqual({ ok: true, value: overview });
  expect(dependencies.scan).toHaveBeenCalledWith(null, true);
  expect(dependencies.createReview).not.toHaveBeenCalled();
  expect(dependencies.createJev).not.toHaveBeenCalled();
  await expect(host.handlers.review({ project: null })).resolves.toMatchObject({ ok: false });
  await expect(host.handlers.local({ project: null, refresh: false })).resolves.toEqual({ ok: true, value: overview });
});

test("reuses one host review job controller until plugin teardown", async () => {
  const close = vi.fn();
  const review = vi.fn(async () => ({ ok: false, message: "unavailable" }));
  dependencies.createReview.mockReturnValue({ close, handlers: { review } });
  const host = createInsightsHost();
  await host.handlers.review({ project: null });
  await host.handlers.review({ project: "example" });
  expect(dependencies.createReview).toHaveBeenCalledOnce();
  host.close();
  expect(close).toHaveBeenCalledOnce();
});

test("has a stable per-host-port state file and rejects relative overrides", () => {
  expect(insightsStatePath("/agent", { PI_CHAT_PORT: "9182" })).toBe("/agent/pi-chat/session-insights/9182.sqlite");
  expect(insightsStatePath("/agent", { PI_CHAT_PORT: "../shared" })).toBe("/agent/pi-chat/session-insights/8788.sqlite");
  expect(insightsStatePath("/agent", { PI_CHAT_SESSION_INSIGHTS_DB: "/state/local.sqlite" })).toBe("/state/local.sqlite");
  expect(() => insightsStatePath("/agent", { PI_CHAT_SESSION_INSIGHTS_DB: "state/local.sqlite" })).toThrow("absolute");
});
