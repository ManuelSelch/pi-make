import { expect, test, vi } from "vitest";
import { z } from "zod";
import { createCoordinator, type Ports } from "../coordinator.js";
import type { Run } from "../state.js";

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
    replyNotice: vi.fn(async () => {}),
    integrate: async () => ({ kind: "ready", candidate: { sha: "candidate", base: "base" } }),
    check: checked, inspect, push, ci, describe: () => ({ branch: "main", target: "origin/main", todo: "todo", progress: "doing", review: "review", done: "done", factory: "factory", reviewer: "human", retries: 1, ciTimeoutMs: 1000 }),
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

function deferred() {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  return { pending, release };
}

function repository(count: number, workerLimit?: number) {
  const f = fixture();
  const tasks = Array.from({ length: count }, (_, n) => ({ id: `${n + 1}`, title: `Task ${n + 1}`, ticket: `T-${n + 1}` }));
  const records = new Map(tasks.map(task => [task.id, { status: "todo", assigneeId: "factory" }]));
  const record = (id: string) => records.get(id)!;
  const describe = f.ports.describe;
  f.ports.describe = () => ({ ...describe(), workerLimit });
  f.ports.tracker = {
    queue: async () => tasks.filter(task => record(task.id).status === "todo"),
    lookup: async id => ({ ...record(id) }), description: async id => `Change ${id}`,
    move: async (id, status) => { record(id).status = status; },
    assign: async (id, assigneeId) => { record(id).assigneeId = assigneeId; },
  };
  f.ports.checkout = async run => `/work/${run.id}`;
  f.ports.session = async run => ({ sessionId: run.id });
  f.ports.prompt = async id => { await f.control.report(id, { kind: "ready" }); };
  f.restart();
  return { ...f, get control() { return f.control; }, tasks };
}

test("dispatches five turns by default; overlapping polls never duplicate one and a sixth waits", async () => {
  const f = repository(6);
  const gates = Array.from({ length: 5 }, deferred);
  const prompt = vi.fn(async (id: string) => { await gates[Number(id) - 1]?.pending; });
  f.ports.prompt = prompt;
  await f.tick();
  const active = f.tick();
  await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(5));
  await Promise.all([f.tick(), f.tick()]);
  expect(f.control.board().queue.map(task => task.id)).toEqual(["6"]);
  expect(prompt.mock.calls.map(([id]) => id)).toEqual(["1", "2", "3", "4", "5"]);

  await f.control.report("1", { kind: "question", detail: "What should change?" });
  gates[0]!.release();
  await vi.waitFor(() => expect(f.runs[0]?.step).toBe("handoff"));
  await f.tick(2);
  expect(prompt.mock.calls.map(([id]) => id)).toEqual(["1", "2", "3", "4", "5", "6"]);
  for (const gate of gates) gate.release();
  await active;
});

test("queues a reply behind an active turn at a configured limit without interrupting it", async () => {
  const f = repository(2, 1);
  const gate = deferred();
  const prompt = vi.fn(async (id: string, message: string) => {
    if (id === "2") await gate.pending;
    await f.control.report(id, id === "1" && !message.includes("Use option B")
      ? { kind: "question", detail: "Which option?" } : { kind: "ready" });
  });
  f.ports.prompt = prompt;
  await f.tick(3);
  const active = f.tick();
  await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(2));
  const record = vi.fn();
  expect(await f.control.answer("1", undefined, "Use option B", record)).toBe(true);
  f.control.wakeReplies();
  expect(record).toHaveBeenCalledExactlyOnceWith("Use option B");
  expect(f.control.board().active.find(run => run.id === "1")?.replyQueued).toBe(true);
  await f.tick(2);
  expect(prompt).toHaveBeenCalledTimes(2);
  gate.release();
  await active;
  await vi.waitFor(() => expect(prompt).toHaveBeenLastCalledWith("1", expect.stringContaining("Use option B"), true));
});

test("recovers an interrupted turn without replay and isolates an unrelated run failure", async () => {
  const f = repository(3);
  await f.tick();
  Object.assign(f.runs[0]!, { inTurn: true, sessionId: "1" });
  const lookup = f.ports.tracker.lookup;
  f.ports.tracker.lookup = async id => {
    if (id === "2") throw new Error("Tracker error for this task");
    return lookup(id);
  };
  const prompt = vi.spyOn(f.ports, "prompt");
  const describe = f.ports.describe;
  f.ports.describe = () => ({ ...describe(), workerLimit: 1 });
  f.restart();
  await f.tick(6);
  expect(prompt.mock.calls.map(([id]) => id)).toEqual(["3"]);
  expect(f.runs.map(run => run.step)).toEqual(["review", "implement", "approval"]);
});

test("serializes approvals on one target, rechecks a moved base, and does not wait for CI", async () => {
  const f = repository(4, 1);
  const last = f.tasks.pop()!;
  const first = deferred();
  const ci = deferred();
  let base = "initial";
  f.ports.integrate = async run => ({ kind: "ready", candidate: { sha: `candidate-${run.id}-${base}`, base } });
  f.push.mockImplementation(async (_path, candidate) => {
    if (candidate.sha === "candidate-1-initial") await first.pending;
    if (candidate.base !== base) return "moved";
    base = candidate.sha;
    return "accepted";
  });
  f.ci.mockImplementation(async () => { await ci.pending; return { outcome: "waiting" }; });
  await f.tick(7);
  const approve = async (id: string) => {
    const review = await f.control.review(id);
    expect(await f.control.decide(id, review!.revision)).toBe(true);
    return review!.revision;
  };
  await approve("1");
  const stale = await approve("2");
  await f.tick();
  const pushing = f.tick();
  await vi.waitFor(() => expect(f.push).toHaveBeenCalledTimes(1));
  await f.tick();
  expect(f.push).toHaveBeenCalledTimes(1);
  first.release();
  await pushing;

  const prompt = vi.spyOn(f.ports, "prompt");
  f.tasks.push(last);
  const checkingCi = f.tick();
  await vi.waitFor(() => expect(f.runs[1]?.step).toBe("merge"));
  await f.tick(3);
  expect(f.runs.slice(0, 3).map(run => run.step)).toEqual(["ci", "approval", "approval"]);
  expect(prompt).toHaveBeenCalledWith("4", expect.any(String));
  expect(await f.control.decide("2", stale)).toBe(false);
  expect(f.checked).toHaveBeenCalledWith("/work/2", expect.objectContaining({ base: "candidate-1-initial" }), expect.anything());
  await approve("2");
  await f.tick(2);
  expect(f.push).toHaveBeenLastCalledWith("/work/2", { sha: "candidate-2-candidate-1-initial", base: "candidate-1-initial" });
  ci.release();
  await checkingCi;
});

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

  expect(f.checked).toHaveBeenLastCalledWith("/work", { sha: "candidate", base: "base" }, expect.objectContaining({ id: "id" }));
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
  expect(f.ci).toHaveBeenCalledWith("candidate");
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
  const prompt = vi.fn(async (id: string, message: string) => {
    runDuringFeedback(f.control.board().active[0]);
    await original(id, message);
  });
  f.ports.prompt = prompt;
  expect(await f.control.decide("id", review!.revision, "Check project boundaries.")).toBe(true);
  await f.tick(8);
  expect(prompt).toHaveBeenCalledWith("session", expect.stringContaining("Check project boundaries."));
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

test("a question accepts one exact reply while the turn is still running, then resumes the same repair", async () => {
  const f = fixture();
  await f.tick();
  Object.assign(f.runs[0]!, { issue: "ci", returnedFrom: "CI on main", request: "Repair CI", turn: "implement" });
  const prepare = f.ports.prepareCiRepair = vi.fn(async () => {});
  const record = vi.fn();
  const reply = "  Approved.\nKeep this layout.  ";
  f.ports.prompt = vi.fn(async (id, _message, hidden) => {
    if (!hidden) {
      await f.control.report(id, { kind: "question", detail: "Approve this mockup?" });
      expect(f.control.board().active[0]?.issue).toBe("question");
      expect(await f.control.answer(id, "/saved", reply, record)).toBe(true);
      await expect(f.control.answer(id, "/saved", "Another reply", record)).rejects.toThrow("already queued");
      expect(f.control.board().active[0]).toMatchObject({ replyQueued: true });
      expect(record).toHaveBeenCalledExactlyOnceWith(reply);
    } else {
      expect(f.control.board().active[0]).toMatchObject({ phase: "Implementing", returnedFrom: "CI on main" });
      expect(f.control.board().active[0]?.replyQueued).toBeUndefined();
      expect(await f.control.answer(id, "/saved", "Steer the active turn", record)).toBe(false);
      await f.control.report(id, { kind: "ready" });
    }
  });
  await f.tick();
  await vi.waitFor(() => expect(f.runs[0]?.step).toBe("merge"));
  await f.tick(4);
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(f.ports.prompt).toHaveBeenNthCalledWith(2, "session", expect.stringContaining(reply), true);
  expect(f.control.board().active[0]?.issue).toBe("approval");
  expect(f.push).not.toHaveBeenCalled();
});

test("a reply during tracker handoff is recorded before the tracker releases the run", async () => {
  const f = fixture();
  f.ports.prompt = vi.fn(async (id, _message, hidden) => {
    await f.control.report(id, hidden ? { kind: "ready" } : { kind: "question", detail: "Question?" });
  });
  await f.tick(2);
  const move = f.ports.tracker.move;
  let started!: () => void, release!: () => void;
  const handoffStarted = new Promise<void>(resolve => { started = resolve; });
  const gate = new Promise<void>(resolve => { release = resolve; });
  f.ports.tracker.move = async (...args) => { if (args[1] === "review") { started(); await gate; } await move(...args); };
  const handoff = f.tick();
  await handoffStarted;
  const record = vi.fn();
  expect(await f.control.answer("session", "/saved", "Reply during handoff", record)).toBe(true);
  expect(record).toHaveBeenCalledExactlyOnceWith("Reply during handoff");
  expect(f.control.board().active[0]?.replyQueued).toBe(true);
  expect(f.ports.prompt).toHaveBeenCalledTimes(1);
  release();
  await handoff;
  await vi.waitFor(() => expect(f.ports.prompt).toHaveBeenNthCalledWith(2, "session", expect.stringContaining("Reply during handoff"), true));
});

test("a queued reply rejected because the task moved is reported to its session", async () => {
  const f = fixture();
  f.ports.prompt = async id => { await f.control.report(id, { kind: "question", detail: "Question?" }); };
  await f.tick(3);
  expect(await f.control.answer("reopened", "/saved", "Answer", () => {})).toBe(true);
  f.setStatus("done");
  await f.tick();
  expect(f.ports.replyNotice).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "reopened" }), expect.stringContaining("task changed"));
  expect(f.control.board().active[0]?.replyQueued).toBeUndefined();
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
  expect(await f.control.answer("session", "/saved", "Per project", () => {})).toBe(true);
  expect(f.control.board().active[0]).toMatchObject({ replyQueued: true });
  await f.tick(9);
  expect(f.control.board().active[0]?.issue).toBe("approval");
  expect(f.push).not.toHaveBeenCalled();
});
