import { expect, test, vi } from "vitest";
import { z } from "zod";
import { createCoordinator, type Ports } from "../coordinator.js";
import type { Run } from "../state.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function fixture() {
  let status = "todo";
  let assigneeId = "factory";
  const runs: Run[] = [];
  const checked = vi.fn<Ports["check"]>().mockResolvedValue({ ok: true, detail: "" });
  const push = vi.fn<Ports["push"]>().mockResolvedValue("accepted");
  const ci = vi.fn<Ports["ci"]>().mockResolvedValue({ outcome: "green" });
  const inspect = vi.fn<Ports["inspect"]>().mockResolvedValue("-old\n+new");
  const ports: Ports = {
    runs, save: async () => {},
    tracker: {
      queue: async () => status === "todo" && assigneeId === "factory" ? [{ id: "id", title: "Test", ticket: "T-1" }] : [],
      lookup: async () => ({ status, assigneeId }), description: async () => "Make an improvement.",
      move: async (_id, next) => { status = next; }, assign: async (_id, next) => { assigneeId = next; },
    },
    checkout: async () => "/work", session: async () => ({ sessionId: "session", sessionPath: "/saved" }),
    prompt: async () => { await control.report("session", { kind: "ready" }); },
    integrate: async () => ({ kind: "ready", candidate: { sha: "candidate", base: "base" } }),
    check: checked, inspect, push, ci, published: async () => false, describe: () => ({ branch: "main", target: "origin/main", todo: "todo", progress: "doing", review: "review", done: "done", factory: "factory", reviewer: "human", retries: 1, ciTimeoutMs: 1000 }),
  };
  let control = createCoordinator(ports);
  return {
    get control() { return control; }, restart() { control = createCoordinator(ports); },
    ports, checked, ci, inspect, push, runs, status: () => status, assignee: () => assigneeId, setStatus: (value: string) => { status = value; },
    async tick(count = 1) { for (let i = 0; i < count; i++) await control.tick(); },
    async approve() {
      const review = await control.review("id");
      expect(review).toMatchObject({ sha: "candidate", base: "base", target: "origin/main" });
      expect(await control.decide("id", review!.revision)).toBe(true);
      return review!.revision;
    },
  };
}

test("checkout uses the saved ticket and title even if the tracker changes them after claim", async () => {
  const f = fixture();
  const checkout = vi.spyOn(f.ports, "checkout");
  await f.tick();
  f.ports.tracker.queue = async () => [{ id: "id", title: "Renamed", ticket: "NEW-7" }];
  f.restart();
  await f.tick();
  expect(checkout).toHaveBeenCalledWith(expect.objectContaining({ id: "id", title: "Test", ticket: "T-1" }));
});

test("a busy pipeline stays in local checks across restart and never counts as a repair", async () => {
  const f = fixture();
  f.checked.mockResolvedValueOnce({ kind: "busy" });

  await f.tick(4);
  expect(f.control.board().active[0]).toMatchObject({ phase: "Local checks", reason: expect.stringContaining("Waiting") });
  expect(f.runs[0]?.attempts).toBe(0);
  f.restart();
  await f.tick(2);

  expect(f.control.board().active[0]).toMatchObject({ phase: "Approval" });
  expect(f.push).not.toHaveBeenCalled();
});

test("a persistent lock hands off with a retry after the deadline", async () => {
  const now = vi.spyOn(Date, "now");
  try {
    now.mockReturnValue(1000);
    const f = fixture();
    f.checked.mockResolvedValue({ kind: "busy" });
    await f.tick(4);
    now.mockReturnValue(1000 + 5 * 60_000);

    await f.tick(2);

    expect(f.control.board().active[0]).toMatchObject({ issue: "review", canRetryChecks: true, reason: expect.stringContaining("still busy") });
    expect(f.runs[0]?.attempts).toBe(0);
    expect(f.push).not.toHaveBeenCalled();
  } finally { now.mockRestore(); }
});

test("retries PIC-33's saved pre-push handoff without another worker turn or push", async () => {
  const f = fixture();
  f.checked.mockRejectedValueOnce(new Error("pipeline busy"));
  const prompt = vi.spyOn(f.ports, "prompt");
  await f.tick(5);
  f.restart();

  expect(f.control.board().active[0]?.canRetryChecks).toBe(true);
  expect(await f.control.retryChecks("id")).toBe(true);
  expect(await f.control.retryChecks("id")).toBe(false);
  await f.tick(3);

  expect(f.checked).toHaveBeenLastCalledWith("/work", { sha: "candidate", base: "base" }, expect.objectContaining({ id: "id" }), expect.any(AbortSignal));
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(f.control.board().active[0]).toMatchObject({ phase: "Approval" });
  expect(f.push).not.toHaveBeenCalled();
});

test.each(["moved", "changed"] as const)("revalidates a saved candidate before retry: %s", async kind => {
  const f = fixture();
  f.checked.mockRejectedValueOnce(new Error("pipeline busy")).mockResolvedValueOnce({ kind });
  const integrate = vi.spyOn(f.ports, "integrate");
  await f.tick(5);

  expect(await f.control.retryChecks("id")).toBe(true);
  await f.tick(5);

  expect(integrate).toHaveBeenCalledTimes(kind === "moved" ? 2 : 1);
  expect(f.control.board().active[0]?.issue).toBe(kind === "moved" ? "approval" : "review");
  expect(f.push).not.toHaveBeenCalled();
});

test("repairs locally then waits across a restart for approval before any push", async () => {
  const f = fixture();
  f.checked.mockResolvedValueOnce({ ok: false, detail: "unit failed" });
  await f.tick(12);
  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(f.push).not.toHaveBeenCalled();
  expect(f.status()).toBe("review");
  expect(f.assignee()).toBe("human");
  expect(f.control.board().active[0]).toMatchObject({ issue: "approval", phase: "Approval" });
  f.restart();
  await f.tick(3);
  expect(f.push).not.toHaveBeenCalled();
  await f.approve();
  f.restart();
  await f.tick(5);
  expect(f.push).toHaveBeenCalledTimes(1);
  expect(f.ci).toHaveBeenCalledWith("candidate", expect.any(AbortSignal));
  expect(f.status()).toBe("done");
});

test("a moved base invalidates the approval and forces fresh checks and approval", async () => {
  const f = fixture();
  await f.tick(8);
  const revision = await f.approve();
  f.push.mockResolvedValueOnce("moved");
  await f.tick(9);
  expect(f.status()).toBe("review");
  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(await f.control.decide("id", revision)).toBe(false);
  expect(f.ci).not.toHaveBeenCalled();
  await f.approve();
  await f.tick(5);
  expect(f.status()).toBe("done");
});

test("a moved base while reviewing cannot be approved and returns to merge", async () => {
  const f = fixture();
  await f.tick(8);
  const review = await f.control.review("id");
  f.inspect.mockResolvedValueOnce(null);
  expect(await f.control.decide("id", review!.revision)).toBe(false);
  await f.tick(8);
  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(f.push).not.toHaveBeenCalled();
  expect((await f.control.review("id"))?.revision).not.toBe(review?.revision);
});

test("moving the Kaneo card cannot authorize a push", async () => {
  const f = fixture();
  await f.tick(8);
  const review = await f.control.review("id");
  f.setStatus("doing");
  expect(await f.control.decide("id", review!.revision)).toBe(false);
  await f.tick(8);
  expect(f.push).not.toHaveBeenCalled();
  expect(f.control.board().active[0]?.issue).toBe("review");
});

test("feedback reopens the existing session and requires another approval", async () => {
  const f = fixture();
  await f.tick(8);
  const review = await f.control.review("id");
  const runDuringFeedback = vi.fn();
  const original = f.ports.prompt;
  const prompt = vi.fn(async (id: string, message: string, signal: AbortSignal) => {
    runDuringFeedback(f.control.board().active[0]);
    await original(id, message, signal);
  });
  f.ports.prompt = prompt;
  expect(await f.control.decide("id", review!.revision, "Check project boundaries.")).toBe(true);
  await f.tick(8);
  expect(prompt).toHaveBeenCalledWith("session", expect.stringContaining("Check project boundaries."), expect.any(AbortSignal));
  expect(runDuringFeedback).toHaveBeenCalledWith(expect.objectContaining({ phase: "Implementing", returnedFrom: "Approval" }));
  expect(f.control.board().active[0]?.returnedFrom).toBeUndefined();
  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(f.push).not.toHaveBeenCalled();
});

test("red main CI repairs but cannot push a second time without fresh approval", async () => {
  const f = fixture();
  f.ci.mockResolvedValueOnce({ outcome: "red", url: "https://github.com/test/repo/actions/runs/10", detail: "browser suite failed" });
  const requests: string[] = [];
  f.ports.prompt = async (_id, message) => { requests.push(message); await f.control.report("session", { kind: "ready" }); };
  f.ports.prepareCiRepair = vi.fn(async () => {});
  await f.tick(8);
  const old = await f.approve();
  await f.tick(12);
  expect(f.status()).toBe("review");
  expect(f.ports.prepareCiRepair).toHaveBeenCalledWith("/work");
  expect(requests[1]).toContain("browser suite failed");
  expect(f.push).toHaveBeenCalledTimes(1);
  expect(await f.control.decide("id", old)).toBe(false);
  await f.approve();
  await f.tick(5);
  expect(f.status()).toBe("done");
});

test("a failed persisted approval never authorizes a push", async () => {
  const f = fixture();
  await f.tick(8);
  const review = await f.control.review("id");
  f.ports.save = async () => { if (f.runs[0]?.approval) throw new Error("storage offline"); };
  await expect(f.control.decide("id", review!.revision)).rejects.toThrow("storage offline");
  await f.tick(12);
  expect(f.push).not.toHaveBeenCalled();
  expect(f.control.board().status).toBe("unavailable");
});

test("questions hand off and resume, without exposing question text or approving a push", async () => {
  const f = fixture();
  let asked = false;
  f.ports.prompt = async () => {
    if (!asked) { asked = true; await f.control.report("session", { kind: "question", detail: "Which behavior?" }); }
    else await f.control.report("session", { kind: "ready" });
  };
  await f.tick(3);
  expect(f.status()).toBe("review");
  expect(f.assignee()).toBe("human");
  expect(f.control.board().active[0]?.issue).toBe("question");
  expect(z.json().safeParse(f.control.board()).success).toBe(true);
  expect(JSON.stringify(f.control.board())).not.toContain("Which behavior?");
  expect(await f.control.answer("session", "Per project")).toBe(true);
  await f.tick(9);
  expect(f.control.board().active[0]?.issue).toBe("approval");
  expect(f.push).not.toHaveBeenCalled();
});

test("cancelling an agent turn aborts only that turn and frees the worker for another task", async () => {
  const f = fixture();
  const started = deferred<AbortSignal>();
  f.ports.prompt = async (_id, _message, signal) => {
    started.resolve(signal);
    await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
  };
  await f.tick();
  const tick = f.control.tick();
  const signal = await started.promise;
  expect(await f.control.removeRun("id")).toBe(false);
  expect(await f.control.cancelRun("id")).toBe(true);
  await tick;
  expect(signal.aborted).toBe(true);
  expect(await f.control.report("session", { kind: "ready" })).toBe(false);
  expect(f.control.board().recent).toMatchObject([{ id: "id", outcome: "cancelled", sessionId: "session", sessionPath: "/saved" }]);
  expect(f.runs[0]?.worktree).toBe("/work");
  f.ports.tracker.queue = async () => [{ id: "id", title: "First", ticket: "T-1" }, { id: "other", title: "Second", ticket: "T-2" }];
  await f.tick();
  expect(f.control.board().active.map(run => run.id)).toEqual(["other"]);
  expect(f.checked).not.toHaveBeenCalled();
});

test("cancels a waiting run and hides it without making the task eligible after a restart", async () => {
  const f = fixture();
  await f.tick(5);
  expect(f.control.board().active[0]?.issue).toBe("approval");
  expect(await f.control.cancelRun("id")).toBe(true);
  expect(await f.control.cancelRun("id")).toBe(false);
  expect(await f.control.removeRun("id")).toBe(true);
  expect(f.status()).toBe("review");
  expect(f.assignee()).toBe("human");
  f.setStatus("todo");
  f.ports.tracker.queue = async () => [{ id: "id", title: "First", ticket: "T-1" }];
  f.restart();
  await f.tick(3);
  expect(f.control.board()).toMatchObject({ active: [], queue: [], recent: [] });
  expect(f.runs[0]).toMatchObject({ sessionPath: "/saved", worktree: "/work" });
});

test("cancelling an in-flight push waits for remote confirmation without polling CI", async () => {
  const f = fixture();
  await f.tick(5);
  await f.approve();
  await f.tick();
  const started = deferred<void>();
  const pushed = deferred<"accepted">();
  f.push.mockImplementationOnce(async () => { started.resolve(); return pushed.promise; });
  f.ports.published = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(true);
  const tick = f.control.tick();
  await started.promise;
  expect(await f.control.cancelRun("id")).toBe(true);
  expect(f.control.board().active[0]?.cancelling).toBe(true);
  expect(f.ports.published).not.toHaveBeenCalled();
  expect(await f.control.removeRun("id")).toBe(false);
  pushed.resolve("accepted");
  await tick;
  expect(f.control.board().recent).toEqual([]);
  await f.tick();
  expect(f.control.board().recent[0]).toMatchObject({ id: "id", outcome: "cancelled", pushOutcome: "published" });
  expect(f.push).toHaveBeenCalledTimes(1);
  expect(f.ci).not.toHaveBeenCalled();
});

test("cancelling running local checks stops that pipeline and never requests approval", async () => {
  const f = fixture();
  const started = deferred<AbortSignal>();
  f.checked.mockImplementationOnce(async (_path, _candidate, _run, signal) => {
    started.resolve(signal!);
    await new Promise<void>(resolve => signal!.addEventListener("abort", () => resolve(), { once: true }));
    return { ok: false, detail: "Aborted" };
  });
  await f.tick(3);
  const tick = f.control.tick();
  const signal = await started.promise;
  expect(await f.control.cancelRun("id")).toBe(true);
  await tick;
  await f.tick(3);
  expect(signal.aborted).toBe(true);
  expect(f.control.board().recent[0]?.outcome).toBe("cancelled");
  expect(f.checked).toHaveBeenCalledTimes(1);
  expect(f.status()).toBe("doing");
  expect(f.push).not.toHaveBeenCalled();
});

test("explicit restart of a cancelled review creates a new run without reopening the old one", async () => {
  const f = fixture();
  await f.tick(5);
  await f.control.cancelRun("id");
  const reclaims = await Promise.all([f.control.restartRun("id"), f.control.restartRun("id")]);
  expect(reclaims).toEqual([true, false]);
  const fresh = f.control.board().active[0]!;
  expect(fresh.id).not.toBe("id");
  expect(fresh.sessionId).toBeUndefined();
  expect(f.control.board().recent[0]).toMatchObject({ id: "id", outcome: "cancelled", sessionPath: "/saved" });
  expect(await f.control.cancelRun("id")).toBe(false);
  await f.tick();
  expect(f.status()).toBe("doing");
  expect(f.assignee()).toBe("factory");
  expect(f.runs[1]).toMatchObject({ id: "id", attemptId: fresh.id, step: "implement" });
  expect(f.runs[1]?.worktree).toBeUndefined();
});

test("reconciles an interrupted push cancellation from saved state without resending the push", async () => {
  const f = fixture();
  f.runs.push({ id: "id", ticket: "T-1", title: "Test", step: "cancelling", since: 0, attempts: 0,
    candidate: { sha: "candidate", base: "base" }, confirmPush: true });
  f.ports.published = vi.fn().mockResolvedValue(false);
  f.restart();
  await f.tick();
  expect(f.control.board().recent[0]).toMatchObject({ outcome: "cancelled", pushOutcome: "not-published" });
  expect(f.push).not.toHaveBeenCalled();
  expect(f.ci).not.toHaveBeenCalled();
});
