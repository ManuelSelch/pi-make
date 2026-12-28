import { expect, test, vi } from "vitest";
import { createReviewHandlers } from "../review-host.js";
import { reviewContract, type Batch } from "../../contract.js";
import { ReviewSetupError } from "../bridge.js";

const frozen: Batch = { version: 1, worktree: "sample", model: "example/model", provider: "openrouter", eligible: 1,
  cases: [{ id: "1", evidence: [{ quote: "Not there", kind: "User feedback", source: "file:///sample.jsonl#L3" }],
    jevPacket: [{ role: "user", text: "Not there" }] }] };
const prepared = { batch: frozen, python: { path: "/opt/homebrew/bin/python3", version: "3.12.8" } };
function fixture() {
  const bridge = { prepare: vi.fn(async () => prepared), submit: vi.fn(async () => []) };
  return { bridge, handlers: createReviewHandlers({ getSession: async () => ({ projectPath: "/sample" }) }, bridge) };
}

test("preparing and cancelling a batch never submits it", async () => {
  const { handlers, bridge } = fixture();
  const response = await handlers.prepare({ sessionId: "a" });
  if (!response.ok || !response.value.jobId) throw new Error("Missing prepared batch");
  const input = { sessionId: "a", jobId: response.value.jobId };
  expect(reviewContract.methods.prepare.output.parse(response)).toEqual({ ok: true, value: { jobId: input.jobId, ...prepared } });
  expect(bridge.prepare).toHaveBeenCalledWith("/sample", expect.any(AbortSignal));
  expect(bridge.submit).not.toHaveBeenCalled();
  expect((await handlers.approve({ ...input, sessionId: "b" })).ok).toBe(false);
  expect((await handlers.cancel(input)).ok).toBe(true);
  expect((await handlers.approve(input)).ok).toBe(false);
  expect(bridge.submit).not.toHaveBeenCalled();
});

test("approval submits the server-held snapshot once", async () => {
  const { handlers, bridge } = fixture();
  const response = await handlers.prepare({ sessionId: "a" });
  if (!response.ok || !response.value.jobId) throw new Error("Missing prepared batch");
  expect(reviewContract.methods.prepare.output.parse(response)).toEqual({ ok: true, value: { jobId: response.value.jobId, ...prepared } });
  const input = { sessionId: "a", jobId: response.value.jobId };
  expect(await handlers.approve(input)).toEqual({ ok: true, value: { status: "running" } });
  expect((await handlers.approve(input)).ok).toBe(false);
  expect(bridge.submit).toHaveBeenCalledExactlyOnceWith(prepared, expect.any(AbortSignal));
  expect(await handlers.status(input)).toEqual({ ok: true, value: { status: "ready", cards: [] } });
});

test("returns a safe setup message for a missing explanation model without opening approval", async () => {
  const { handlers, bridge } = fixture();
  bridge.prepare.mockResolvedValueOnce({ ...prepared, batch: { ...frozen, model: " " } });

  await expect(handlers.prepare({ sessionId: "a" })).resolves.toEqual({
    ok: false, message: "Set the explanation model in Follow-up Review settings or set PI_FOLLOW_UP_MODEL on the host.",
  });
  expect(bridge.submit).not.toHaveBeenCalled();
});

test("only exposes known setup failures, not unexpected bridge errors", async () => {
  const { handlers, bridge } = fixture();
  bridge.prepare.mockRejectedValueOnce(new ReviewSetupError("pythonTooOld"));
  bridge.prepare.mockRejectedValueOnce(new Error("secret and transcript"));

  await expect(handlers.prepare({ sessionId: "a" })).resolves.toEqual({
    ok: false, message: "Configured Python is too old. Follow-up Review requires Python 3.10 or later.",
  });
  await expect(handlers.prepare({ sessionId: "a" })).resolves.toEqual({
    ok: false, message: "Unable to scan local sessions. Check the bridge path and host setup.",
  });
});

test("does not expose child details when approved work fails", async () => {
  const { handlers, bridge } = fixture();
  bridge.submit.mockRejectedValueOnce(new Error("secret and transcript"));
  const response = await handlers.prepare({ sessionId: "a" });
  if (!response.ok || !response.value.jobId) throw new Error("Missing prepared batch");
  const input = { sessionId: "a", jobId: response.value.jobId };

  await handlers.approve(input);

  await expect(handlers.status(input)).resolves.toEqual({ ok: true, value: {
    status: "failed", message: "The approved batch failed. Check host credentials and scan again before retrying.",
  } });
});
