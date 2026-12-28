import { expect, test, vi } from "vitest";
import { z } from "zod";
import { createCoordinator, type Ports } from "../coordinator.js";
import type { CheckSummary } from "../../contract.js";
import type { Run } from "../state.js";

function resultGate<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

const passed = { ok: true, detail: "", configFingerprint: "configured", summary: { mode: "task", suites: [{ name: "unit", status: "passed" }] } satisfies CheckSummary };

function fixture() {
  let status = "todo";
  let assigneeId = "factory";
  const runs: Run[] = [];
  const checked = vi.fn<Ports["check"]>().mockResolvedValue(passed);
  const push = vi.fn<Ports["push"]>().mockResolvedValue("accepted");
  const branchCi = vi.fn().mockResolvedValue({ outcome: "green" });
  const ci = vi.fn<Ports["ci"]>().mockResolvedValue({ outcome: "green" });
  const stageBranch = vi.fn().mockResolvedValue({ kind: "accepted", branch: "software-factory/t-1" });
  const branchMatches = vi.fn().mockResolvedValue(true);
  const candidateCurrent = vi.fn<Ports["candidateCurrent"]>().mockResolvedValue(true);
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
    archiveSession: vi.fn<Ports["archiveSession"]>().mockResolvedValue(undefined),
    integrate: async () => ({ kind: "ready", candidate: { sha: "candidate", base: "base" } }),
    check: checked, candidateCurrent, push, stageBranch, branchMatches,
    ci: (sha, signal, branch) => branch ? branchCi(sha, signal, branch) : ci(sha, signal), published: async () => false, describe: () => ({ branch: "main", todo: "todo", progress: "doing", review: "review", done: "done", factory: "factory", reviewer: "human", retries: 1, ciTimeoutMs: 1000 }),
  };
  let control = createCoordinator(ports);
  return {
    get control() { return control; }, restart() { control = createCoordinator(ports); },
    ports, checked, ci, candidateCurrent, push, stageBranch, branchCi, branchMatches, runs, status: () => status, assignee: () => assigneeId, setStatus: (value: string) => { status = value; },
    async start(count = 1) {
      expect(await control.reloadQueue()).toBe(true);
      for (let i = 1; i < count; i++) await control.tick();
    },
    async tick(count = 1) { for (let i = 0; i < count; i++) await control.tick(); },
    async approve() {
      const revision = control.board().active.find(run => run.id === "id")?.approvalRevision;
      expect(revision).toBeDefined();
      expect(await control.decide("id", revision!)).toBe(true);
      return revision!;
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

test("stages the task branch before approval and holds main publication until both gates pass", async () => {
  const f = fixture();
  f.branchCi.mockResolvedValue({ outcome: "waiting" });

  await f.start(6);

  expect(f.stageBranch).toHaveBeenCalledWith("/work", { sha: "candidate", base: "base" }, undefined, expect.any(AbortSignal));
  expect(f.branchCi).toHaveBeenCalledWith("candidate", expect.any(AbortSignal), "software-factory/t-1");
  const run = f.control.board().active[0]!;
  expect(run).toMatchObject({ branchCiStatus: "running", phase: "Branch CI" });
  expect(await f.control.decide("id", run.approvalRevision!)).toBe(true);
  expect(await f.control.pauseRun("id", true)).toBe(true);
  f.restart();
  f.branchCi.mockResolvedValue({ outcome: "green" });
  await f.tick(4);

  expect(f.push).not.toHaveBeenCalled();
  expect(f.control.board().active[0]).toMatchObject({ approved: true, paused: true, branchCiStatus: "green" });

  expect(await f.control.pauseRun("id", false)).toBe(true);
  await f.tick(6);

  expect(f.push).toHaveBeenCalledTimes(1);
  expect(f.ci).toHaveBeenCalledWith("candidate", expect.any(AbortSignal));
  expect(f.status()).toBe("done");
});

test("records approval while branch CI polling is in flight, then rejects a changed remote branch", async () => {
  const f = fixture();
  const pending = resultGate<{ outcome: "green" }>();
  f.branchCi.mockReturnValue(pending.promise);
  await f.start(5);
  const poll = f.control.tick();
  await vi.waitFor(() => expect(f.branchCi).toHaveBeenCalled());

  const revision = f.control.board().active[0]?.approvalRevision;
  expect(await f.control.decide("id", revision!)).toBe(true);
  f.branchMatches.mockResolvedValue(false);
  pending.resolve({ outcome: "green" });
  await poll;
  await f.tick(4);

  expect(f.push).not.toHaveBeenCalled();
  expect(f.control.board().active[0]).toMatchObject({ issue: "review", reason: expect.stringContaining("feature branch changed") });
});

test("rechecks the same branch commit after repair-limit handoff and still waits for approval", async () => {
  const f = fixture();
  const describe = f.ports.describe;
  f.ports.describe = () => ({ ...describe(), retries: 0 });
  f.restart();
  f.branchCi.mockResolvedValue({ outcome: "red" });
  await f.start(7);
  expect(f.control.board().active[0]).toMatchObject({ canRecheckCi: true, branchCiStatus: "failed" });

  f.branchCi.mockResolvedValue({ outcome: "green" });
  expect(await f.control.recheckCi("id")).toBe(true);
  await f.tick(3);

  expect(f.stageBranch).toHaveBeenCalledTimes(1);
  expect(f.branchCi).toHaveBeenLastCalledWith("candidate", expect.any(AbortSignal), "software-factory/t-1");
  expect(f.push).not.toHaveBeenCalled();
  expect(f.control.board().active[0]).toMatchObject({ branchCiStatus: "green", approvalRevision: expect.any(String) });
});

test("rechecks the published commit after main CI handoff without another push", async () => {
  const f = fixture();
  const describe = f.ports.describe;
  f.ports.describe = () => ({ ...describe(), retries: 0 });
  f.restart();
  f.ci.mockResolvedValue({ outcome: "red" });
  await f.start(6);
  await f.approve();
  await f.tick(6);

  expect(f.control.board().active[0]).toMatchObject({ canRecheckCi: true, phase: "CI on main" });
  expect(f.ports.archiveSession).not.toHaveBeenCalled();

  f.ci.mockResolvedValue({ outcome: "green" });
  expect(await f.control.recheckCi("id")).toBe(true);
  await f.tick(4);

  expect(f.push).toHaveBeenCalledTimes(1);
  expect(f.ci).toHaveBeenLastCalledWith("candidate", expect.any(AbortSignal));
  expect(f.status()).toBe("done");
  expect(f.ports.archiveSession).toHaveBeenCalledExactlyOnceWith("/saved");
});

test("uses normal session chat to repair an exhausted branch run without lifting an explicit pause", async () => {
  const f = fixture();
  const describe = f.ports.describe;
  f.ports.describe = () => ({ ...describe(), retries: 0 });
  f.restart();
  f.branchCi.mockResolvedValueOnce({ outcome: "red" });
  await f.start(7);
  expect(await f.control.pauseRun("id", true)).toBe(true);
  const record = vi.fn();
  const prompt = vi.spyOn(f.ports, "prompt");
  f.ports.integrate = async () => ({ kind: "ready", candidate: { sha: "fixed", base: "base" } });

  expect(await f.control.answer("session", "/saved", "Please repair this check.", record)).toBe(true);
  await f.tick(8);

  expect(prompt).toHaveBeenCalledWith("session", expect.stringContaining("Please repair this check."), expect.any(AbortSignal), true);
  expect(record).toHaveBeenCalledExactlyOnceWith("Please repair this check.");
  expect(f.stageBranch).toHaveBeenLastCalledWith("/work", { sha: "fixed", base: "base" }, "candidate", expect.any(AbortSignal));
  expect(f.control.board().active[0]).toMatchObject({ paused: true, branchCiStatus: "green" });
  expect(f.push).not.toHaveBeenCalled();
});

test("starts up to five turns per reload; ticks never scan or admit the sixth", async () => {
  const f = repository(6);
  const gates = Array.from({ length: 5 }, deferred);
  const prompt = vi.fn(async (id: string) => { await gates[Number(id) - 1]?.pending; });
  f.ports.prompt = prompt;
  const queue = vi.spyOn(f.ports.tracker, "queue");
  await f.tick(3);
  expect(queue).not.toHaveBeenCalled();
  await f.start();
  const active = f.tick();
  await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(5));
  await Promise.all([f.tick(), f.tick()]);
  expect(f.control.board().queue.map(task => task.id)).toEqual(["6"]);
  expect(prompt.mock.calls.map(([id]) => id)).toEqual(["1", "2", "3", "4", "5"]);

  await f.control.report("1", { kind: "question", detail: "What should change?" });
  gates[0]!.release();
  await vi.waitFor(() => expect(f.runs[0]?.step).toBe("handoff"));
  await f.tick(2);
  expect(queue).toHaveBeenCalledTimes(1);
  expect(prompt.mock.calls.map(([id]) => id)).toEqual(["1", "2", "3", "4", "5"]);
  await f.start();
  const next = f.tick();
  await vi.waitFor(() => expect(prompt.mock.calls.map(([id]) => id)).toEqual(["1", "2", "3", "4", "5", "6"]));
  for (const gate of gates) gate.release();
  await Promise.all([active, next]);
});

test("cancelling one of two active workers frees its slot without aborting the other", async () => {
  const f = repository(3, 2);
  const gates = new Map<string, { signal: AbortSignal; release: () => void }>();
  f.ports.prompt = async (id, _message, signal) => {
    const gate = deferred();
    gates.set(id, { signal, release: gate.release });
    signal.addEventListener("abort", gate.release, { once: true });
    await gate.pending;
  };
  await f.start();
  const active = f.tick();
  try {
    await vi.waitFor(() => expect([...gates.keys()]).toEqual(["1", "2"]));
    expect(f.control.board().queue.map(task => task.id)).toEqual(["3"]);
    expect(await f.control.cancelRun("1")).toBe(true);
    await vi.waitFor(() => expect(f.control.board().recent).toMatchObject([{ id: "1", outcome: "cancelled" }]));
    expect(gates.get("1")?.signal.aborted).toBe(true);
    expect(gates.get("2")?.signal.aborted).toBe(false);
    await f.start();
    const next = f.tick();
    try {
      await vi.waitFor(() => expect([...gates.keys()]).toEqual(["1", "2", "3"]));
      expect(gates.get("2")?.signal.aborted).toBe(false);
    } finally { gates.get("3")?.release(); await next; }
  } finally { for (const gate of gates.values()) gate.release(); await active; }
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
  await f.start(3);
  await f.start();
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
  await vi.waitFor(() => expect(prompt).toHaveBeenLastCalledWith("1", expect.stringContaining("Use option B"), expect.any(AbortSignal), true));
});

test("recovers an interrupted turn without replay and isolates an unrelated run failure", async () => {
  const f = repository(3);
  await f.start();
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
  expect(f.runs.map(run => run.step)).toEqual(["blocked", "implement", "approval"]);
  expect(f.control.board().active.find(run => run.id === "1")?.issue).toBe("paused");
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
  await f.start(2);
  await f.start(2);
  await f.start(4);
  const approve = async (id: string) => {
    const revision = f.control.board().active.find(run => run.id === id)?.approvalRevision;
    expect(await f.control.decide(id, revision!)).toBe(true);
    return revision!;
  };
  await approve("1");
  const stale = await approve("2");
  await f.tick(2);
  const pushing = f.tick();
  await vi.waitFor(() => expect(f.push).toHaveBeenCalledTimes(1));
  await f.tick();
  expect(f.push).toHaveBeenCalledTimes(1);
  first.release();
  await pushing;

  const prompt = vi.spyOn(f.ports, "prompt");
  f.tasks.push(last);
  await f.start();
  const checkingCi = f.tick();
  await vi.waitFor(() => expect(f.runs[1]?.step).toBe("merge"));
  await f.tick(4);
  expect(f.runs.slice(0, 3).map(run => run.step)).toEqual(["ci", "ci", "approval"]);
  expect(prompt).toHaveBeenCalledWith("4", expect.any(String), expect.any(AbortSignal));
  expect(await f.control.decide("2", stale)).toBe(false);
  expect(f.checked).toHaveBeenCalledWith("/work/2", expect.objectContaining({ base: "candidate-1-initial" }), expect.anything(), expect.any(AbortSignal));
  expect(f.push).toHaveBeenLastCalledWith("/work/2", { sha: "candidate-2-candidate-1-initial", base: "candidate-1-initial" }, expect.any(AbortSignal));
  ci.release();
  await checkingCi;
});

test("checkout uses the saved ticket and title even if the tracker changes them after claim", async () => {
  const f = fixture();
  const checkout = vi.spyOn(f.ports, "checkout");
  await f.start();
  f.ports.tracker.queue = async () => [{ id: "id", title: "Renamed", ticket: "NEW-7" }];
  f.restart();
  await f.tick();
  expect(checkout).toHaveBeenCalledWith(expect.objectContaining({ id: "id", title: "Test", ticket: "T-1" }));
});

test("a busy pipeline stays in local checks across restart and never counts as a repair", async () => {
  const f = fixture();
  f.checked.mockResolvedValueOnce({ kind: "busy" });

  await f.start(4);
  expect(f.control.board().active[0]).toMatchObject({ phase: "Local checks", reason: expect.stringContaining("Waiting") });
  expect(f.runs[0]?.attempts).toBe(0);
  f.restart();
  await f.tick(2);

  expect(f.control.board().active[0]).toMatchObject({ phase: "Branch CI" });
  expect(f.push).not.toHaveBeenCalled();
});

test("a persistent lock hands off with a retry after the deadline", async () => {
  const now = vi.spyOn(Date, "now");
  try {
    now.mockReturnValue(1000);
    const f = fixture();
    f.checked.mockResolvedValue({ kind: "busy" });
    await f.start(4);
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
  await f.start(5);
  f.restart();

  expect(f.control.board().active[0]?.canRetryChecks).toBe(true);
  expect(await f.control.retryChecks("id")).toBe(true);
  expect(await f.control.retryChecks("id")).toBe(false);
  await f.tick(3);

  expect(f.checked).toHaveBeenLastCalledWith("/work", { sha: "candidate", base: "base" }, expect.objectContaining({ id: "id" }), expect.any(AbortSignal));
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(f.control.board().active[0]).toMatchObject({ phase: "Branch CI" });
  expect(f.push).not.toHaveBeenCalled();
});

test.each(["moved", "changed"] as const)("revalidates a saved candidate before retry: %s", async kind => {
  const f = fixture();
  f.checked.mockRejectedValueOnce(new Error("pipeline busy")).mockResolvedValueOnce({ kind });
  const integrate = vi.spyOn(f.ports, "integrate");
  await f.start(5);

  expect(await f.control.retryChecks("id")).toBe(true);
  await f.tick(5);

  expect(integrate).toHaveBeenCalledTimes(kind === "moved" ? 2 : 1);
  expect(f.control.board().active[0]?.issue).toBe(kind === "moved" ? "approval" : "review");
  expect(f.push).not.toHaveBeenCalled();
});

test("repairs locally then waits across a restart for approval before publishing to main", async () => {
  const f = fixture();
  f.checked.mockResolvedValueOnce({ ...passed, ok: false, detail: "unit failed", summary: { mode: "task", suites: [{ name: "unit", status: "failed" }] } });
  await f.start(12);
  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(f.push).not.toHaveBeenCalled();
  expect(f.status()).toBe("review");
  expect(f.assignee()).toBe("human");
  expect(f.control.board().active[0]).toMatchObject({ issue: "approval", phase: "Approval", branchCiStatus: "green" });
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

test("archives the saved session only after green CI and durable completion", async () => {
  const f = fixture();
  f.ci.mockResolvedValue({ outcome: "waiting" });
  const save = vi.spyOn(f.ports, "save");
  await f.start(8);
  await f.approve();
  await f.tick(5);
  expect(f.ports.archiveSession).not.toHaveBeenCalled();

  f.ci.mockResolvedValue({ outcome: "green" });
  await f.tick();
  expect(f.ports.archiveSession).not.toHaveBeenCalled();
  save.mockClear();
  await f.tick(2);

  expect(f.status()).toBe("done");
  expect(f.control.board().recent).toMatchObject([{ outcome: "done", sessionPath: "/saved" }]);
  expect(f.ports.archiveSession).toHaveBeenCalledExactlyOnceWith("/saved");
  expect(save).toHaveBeenCalledBefore(vi.mocked(f.ports.archiveSession));
});

test("retries interrupted session archival without undoing Done or archiving cancelled and existing history", async () => {
  const f = fixture();
  vi.mocked(f.ports.archiveSession).mockRejectedValueOnce(new Error("Session busy"));
  await f.start(8);
  await f.approve();
  await f.tick(5);
  expect(f.ports.archiveSession).toHaveBeenCalledTimes(1);
  expect(f.runs[0]).toMatchObject({ step: "done", archivePending: true });
  expect(f.status()).toBe("done");
  await f.tick();
  expect(f.ports.archiveSession).toHaveBeenCalledTimes(1);

  f.runs.push(
    { id: "old", title: "Already completed", ticket: "T-2", step: "done", since: 0, attempts: 0, sessionPath: "/old" },
    { id: "cancelled", title: "Cancelled", ticket: "T-3", step: "cancelled", since: 0, attempts: 0, sessionPath: "/cancelled" },
  );
  f.restart();
  expect(f.control.needsTick()).toBe(true);
  await Promise.all([f.tick(), f.tick()]);
  f.restart();
  await f.tick();

  expect(vi.mocked(f.ports.archiveSession).mock.calls).toEqual([["/saved"], ["/saved"]]);
  expect(f.control.needsTick()).toBe(false);
});

test.each([false, true])("a moved base keeps run approval with reused=%s", async reused => {
  const f = fixture();
  await f.start(8);
  const revision = await f.approve();
  f.push.mockResolvedValueOnce("moved");
  f.ports.integrate = async () => ({ kind: "ready", candidate: { sha: "rebuilt", base: "advanced" } });
  f.checked.mockResolvedValueOnce({ ...passed, summary: { mode: "incremental", suites: [{ name: "unit", status: reused ? "reused" : "passed" }] } });
  f.ci.mockResolvedValue({ outcome: "waiting" });

  await f.tick(3);
  f.restart();
  await f.tick(6);

  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(f.runs[0]?.approval?.revision).toBe(revision);
  expect(await f.control.decide("id", revision)).toBe(false);
  expect(f.control.board().active[0]).toMatchObject({ approved: true, localChecks: { mode: "incremental", suites: [{ name: "unit", status: reused ? "reused" : "passed" }] }, phase: "CI on main" });
  expect(f.ci).toHaveBeenCalledWith("rebuilt", expect.any(AbortSignal));
});

test.each([false, true])("a conflict preserves the last successful comparison base and keeps approval (scope expansion: %s)", async expanded => {
  const f = fixture();
  await f.start(8);
  const revision = await f.approve();
  f.push.mockResolvedValueOnce("moved");
  f.ports.integrate = vi.fn<Ports["integrate"]>()
    .mockResolvedValueOnce({ kind: "conflict" })
    .mockResolvedValue({ kind: "ready", candidate: { sha: "resolved", base: "advanced" } });
  f.checked.mockImplementationOnce(async (_path, _candidate, run) => {
    expect(run.localCheck).toMatchObject({ sha: "candidate", summary: passed.summary });
    return expanded ? { kind: "scope" } : { ...passed, summary: { mode: "incremental", suites: [...passed.summary.suites] } };
  });
  f.ci.mockResolvedValue({ outcome: "waiting" });

  await f.tick(9);

  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(f.runs[0]?.approval?.revision).toBe(revision);
  expect(f.push).toHaveBeenCalledTimes(expanded ? 1 : 2);
  if (expanded) expect(f.control.board().active[0]).toMatchObject({ approved: true, issue: "review", reason: expect.stringContaining("outside the reviewed scope") });
  else expect(f.control.board().active[0]).toMatchObject({ approved: true, localChecks: { mode: "incremental", suites: passed.summary.suites }, phase: "CI on main" });
});

test("an edited worktree cannot be approved and stops for inspection", async () => {
  const f = fixture();
  await f.start(8);
  const revision = f.control.board().active[0]?.approvalRevision;
  f.candidateCurrent.mockResolvedValueOnce(false);
  expect(await f.control.decide("id", revision!)).toBe(false);
  await f.tick(8);
  expect(f.checked).toHaveBeenCalledTimes(1);
  expect(f.push).not.toHaveBeenCalled();
  expect(f.control.board().active[0]?.issue).toBe("review");
});

test("moving the Kaneo card cannot authorize a push", async () => {
  const f = fixture();
  await f.start(8);
  const revision = f.control.board().active[0]?.approvalRevision;
  f.setStatus("doing");
  expect(await f.control.decide("id", revision!)).toBe(false);
  await f.tick(8);
  expect(f.push).not.toHaveBeenCalled();
  expect(f.control.board().active[0]?.issue).toBe("review");
});

test("feedback reopens the existing session and requires another approval", async () => {
  const f = fixture();
  await f.start(8);
  const runDuringFeedback = vi.fn();
  const original = f.ports.prompt;
  const prompt = vi.fn(async (id: string, message: string, signal: AbortSignal, hidden?: boolean) => {
    runDuringFeedback(f.control.board().active[0]);
    await original(id, message, signal, hidden);
  });
  f.ports.prompt = prompt;
  expect(await f.control.answer("session", "/saved", "Check project boundaries.", vi.fn())).toBe(true);
  await f.tick(8);
  expect(prompt).toHaveBeenCalledWith("session", expect.stringContaining("Check project boundaries."), expect.any(AbortSignal), true);
  expect(runDuringFeedback).toHaveBeenCalledWith(expect.objectContaining({ phase: "Working", returnedFrom: "Approval" }));
  expect(f.control.board().active[0]?.returnedFrom).toBeUndefined();
  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(f.push).not.toHaveBeenCalled();
});

test("red main CI repairs from the last successful local check and waits for green on the repaired commit", async () => {
  const f = fixture();
  f.ci.mockResolvedValueOnce({ outcome: "red", url: "https://github.com/test/repo/actions/runs/10", detail: "browser suite failed" });
  const requests: string[] = [];
  f.ports.prompt = async (_id, message) => { requests.push(message); await f.control.report("session", { kind: "ready" }); };
  f.ports.prepareCiRepair = vi.fn(async () => {});
  await f.start(8);
  const old = await f.approve();
  f.ports.integrate = async () => ({ kind: "ready", candidate: { sha: "repair", base: "candidate" } });
  f.ci.mockResolvedValue({ outcome: "waiting" });
  f.checked.mockImplementationOnce(async (_path, _candidate, run) => {
    expect(run.localCheck).toMatchObject({ sha: "candidate", summary: passed.summary });
    return { ...passed, summary: { mode: "incremental", suites: [...passed.summary.suites] } };
  });

  await f.tick(12);
  expect(f.status()).toBe("doing");
  expect(f.ports.prepareCiRepair).toHaveBeenCalledWith("/work");
  expect(requests[1]).toContain("browser suite failed");
  expect(requests[1]).toContain("original task scope");
  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(f.push).toHaveBeenCalledTimes(2);
  expect(await f.control.decide("id", old)).toBe(false);
  expect(f.ci.mock.calls.map(([sha]) => sha)).toContain("repair");
  expect(f.ci.mock.calls[0]?.[0]).toBe("candidate");

  f.ci.mockResolvedValue({ outcome: "green" });
  await f.tick(2);
  expect(f.status()).toBe("done");
});

test("a failed persisted approval never authorizes a push", async () => {
  const f = fixture();
  await f.start(8);
  const revision = f.control.board().active[0]?.approvalRevision;
  f.ports.save = async () => { if (f.runs[0]?.approval) throw new Error("storage offline"); };
  await expect(f.control.decide("id", revision!)).rejects.toThrow("storage offline");
  await f.tick(12);
  expect(f.push).not.toHaveBeenCalled();
  expect(f.control.board().status).toBe("unavailable");
});

test("a question accepts one exact reply while the turn is still running, then resumes the same repair", async () => {
  const f = fixture();
  await f.start();
  Object.assign(f.runs[0]!, { issue: "ci", returnedFrom: "CI on main", request: "Repair CI", turn: "implement" });
  const prepare = f.ports.prepareCiRepair = vi.fn(async () => {});
  const record = vi.fn();
  const reply = "  Approved.\nKeep this layout.  ";
  f.ports.prompt = vi.fn(async (id, _message, _signal, hidden) => {
    if (!hidden) {
      await f.control.report(id, { kind: "question", detail: "Approve this mockup?" });
      expect(f.control.board().active[0]?.issue).toBe("question");
      expect(await f.control.answer(id, "/saved", reply, record)).toBe(true);
      await expect(f.control.answer(id, "/saved", "Another reply", record)).rejects.toThrow("already queued");
      expect(f.control.board().active[0]).toMatchObject({ replyQueued: true });
      expect(record).toHaveBeenCalledExactlyOnceWith(reply);
    } else {
      expect(f.control.board().active[0]).toMatchObject({ phase: "Working", returnedFrom: "CI on main" });
      expect(f.control.board().active[0]?.replyQueued).toBeUndefined();
      expect(await f.control.answer(id, "/saved", "Steer the active turn", record)).toBe(false);
      await f.control.report(id, { kind: "ready" });
    }
  });
  await f.tick();
  await vi.waitFor(() => expect(f.runs[0]?.step).toBe("merge"));
  await f.tick(4);
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(f.ports.prompt).toHaveBeenNthCalledWith(2, "session", expect.stringContaining(reply), expect.any(AbortSignal), true);
  expect(f.control.board().active[0]?.issue).toBe("approval");
  expect(f.push).not.toHaveBeenCalled();
});

test("a turn without a report pauses and repeated interruptions can resume the same run in chat", async () => {
  const f = fixture();
  const record = vi.fn();
  const prompt = vi.fn<Ports["prompt"]>()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error("connection dropped again"))
    .mockImplementationOnce(async id => { expect(await f.control.report(id, { kind: "ready" })).toBe(true); });
  f.ports.prompt = prompt;
  await f.start(3);
  expect(f.control.board().active[0]).toMatchObject({ id: "id", issue: "paused", reason: "Paused — continue in session." });
  expect(await f.control.report("session", { kind: "ready" })).toBe(false);
  expect(await f.control.answer("other", "/other", "continue", record)).toBe(false);

  // Simulate reopening the saved session after a server restart.
  f.restart();
  f.ports.session = async run => ({ sessionId: run.sessionId!, sessionPath: run.sessionPath });
  expect(await f.control.answer("reopened", "/saved", "Continue from here", record)).toBe(true);
  expect(f.control.board().active[0]?.replyQueued).toBe(true);
  await f.tick(3);
  expect(f.control.board().active[0]?.issue).toBe("paused");
  expect(await f.control.answer("reopened", "/saved", "Try again", record)).toBe(true);
  await f.tick(6);

  expect(record.mock.calls).toEqual([["Continue from here"], ["Try again"]]);
  expect(prompt).toHaveBeenNthCalledWith(2, "reopened", expect.stringContaining("Continue from here"), expect.any(AbortSignal), true);
  expect(prompt).toHaveBeenNthCalledWith(3, "reopened", expect.stringContaining("Try again"), expect.any(AbortSignal), true);
  expect(f.runs).toMatchObject([{ id: "id", sessionPath: "/saved", worktree: "/work", attempts: 0 }]);
  expect(f.control.board().active[0]?.issue).toBe("approval");
  expect(f.checked).toHaveBeenCalledTimes(1);
  expect(f.push).not.toHaveBeenCalled();
});

test("a reply during tracker handoff is recorded before the tracker releases the run", async () => {
  const f = fixture();
  f.ports.prompt = vi.fn(async (id, _message, _signal, hidden) => {
    await f.control.report(id, hidden ? { kind: "ready" } : { kind: "question", detail: "Question?" });
  });
  await f.start(2);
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
  await vi.waitFor(() => expect(f.ports.prompt).toHaveBeenNthCalledWith(2, "session", expect.stringContaining("Reply during handoff"), expect.any(AbortSignal), true));
});

test("cancelling a queued reply reports it in the session and prevents a resumed turn", async () => {
  const f = fixture();
  const prompt = vi.fn(async (id: string) => { await f.control.report(id, { kind: "question", detail: "Question?" }); });
  f.ports.prompt = prompt;
  await f.start(3);
  expect(await f.control.answer("session", "/saved", "My reply", () => {})).toBe(true);
  expect(await f.control.cancelRun("id")).toBe(true);
  f.control.wakeReplies();
  await f.tick();
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(f.ports.replyNotice).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "session" }), expect.stringContaining("cancelled"));
  expect(f.control.board().recent).toContainEqual(expect.objectContaining({ outcome: "cancelled" }));
});

test("a queued reply rejected because the task moved is reported to its session", async () => {
  const f = fixture();
  f.ports.prompt = async id => { await f.control.report(id, { kind: "question", detail: "Question?" }); };
  await f.start(3);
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
  await f.start(3);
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

test("cancelling an agent turn aborts only that turn and frees the worker for another task", async () => {
  const f = fixture();
  const started = resultGate<AbortSignal>();
  f.ports.prompt = async (_id, _message, signal) => {
    started.resolve(signal);
    await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
  };
  await f.start();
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
  await f.start();
  expect(f.control.board().active.map(run => run.id)).toEqual(["other"]);
  expect(f.checked).not.toHaveBeenCalled();
});

test("cancels a waiting run and hides it without making the task eligible after a restart", async () => {
  const f = fixture();
  await f.start(5);
  expect(f.control.board().active[0]?.issue).toBe("approval");
  expect(await f.control.cancelRun("id")).toBe(true);
  expect(await f.control.cancelRun("id")).toBe(false);
  expect(await f.control.removeRun("id")).toBe(true);
  expect(f.status()).toBe("review");
  expect(f.assignee()).toBe("human");
  f.setStatus("todo");
  f.ports.tracker.queue = async () => [{ id: "id", title: "First", ticket: "T-1" }];
  f.restart();
  await f.start(3);
  expect(f.control.board()).toMatchObject({ active: [], queue: [], recent: [] });
  expect(f.runs[0]).toMatchObject({ sessionPath: "/saved", worktree: "/work" });
});

test("cancelling an in-flight push waits for remote confirmation without polling CI", async () => {
  const f = fixture();
  await f.start(5);
  await f.approve();
  await f.tick(2);
  const started = resultGate<void>();
  const pushed = resultGate<"accepted">();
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
  const started = resultGate<AbortSignal>();
  f.checked.mockImplementationOnce(async (_path, _candidate, _run, signal) => {
    started.resolve(signal!);
    await new Promise<void>(resolve => signal!.addEventListener("abort", () => resolve(), { once: true }));
    return { ...passed, ok: false, detail: "Aborted", summary: { mode: "task", suites: [{ name: "unit", status: "failed" }] } };
  });
  await f.start(3);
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
  await f.start(5);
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
