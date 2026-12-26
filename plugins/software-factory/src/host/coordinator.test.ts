import { expect, test, vi } from "vitest";
import { z } from "zod";
import { createCoordinator, type Ports } from "./coordinator.js";
import type { Run } from "./state.js";

function fixture() {
  let status = "todo";
  let assigneeId = "factory";
  const runs: Run[] = [];
  const checked = vi.fn<Ports["check"]>().mockResolvedValue({ ok: true, detail: "" });
  const push = vi.fn<Ports["push"]>().mockResolvedValue("accepted");
  const ci = vi.fn<Ports["ci"]>().mockResolvedValue({ outcome: "green" });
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
    check: checked, push, ci, describe: () => ({ branch: "main", todo: "todo", progress: "doing", review: "review", done: "done", factory: "factory", reviewer: "human", retries: 1, ciTimeoutMs: 1000 }),
  };
  const control = createCoordinator(ports);
  return { control, ports, checked, ci, push, runs, status: () => status, assignee: () => assigneeId };
}

test("repairs locally before any direct push and completes only on green CI", async () => {
  const f = fixture();
  f.checked.mockResolvedValueOnce({ ok: false, detail: "unit failed" });
  for (let i = 0; i < 4; i++) await f.control.tick();
  expect(f.checked).toHaveBeenCalledTimes(1);
  expect(f.push).not.toHaveBeenCalled();
  for (let i = 0; i < 10; i++) await f.control.tick();
  expect(f.checked).toHaveBeenCalledTimes(2);
  expect(f.push).toHaveBeenCalledTimes(1);
  expect(f.ci).toHaveBeenCalledWith("candidate");
  expect(f.status()).toBe("done");
});

test("red main CI starts a new repair without marking the task done", async () => {
  const f = fixture();
  f.ci.mockResolvedValueOnce({ outcome: "red", url: "https://github.com/test/repo/actions/runs/10", detail: "browser suite failed" });
  const requests: string[] = [];
  f.ports.prompt = async (_id, message) => { requests.push(message); await f.control.report("session", { kind: "ready" }); };
  f.ports.prepareCiRepair = vi.fn(async () => {});
  for (let i = 0; i < 6; i++) await f.control.tick();
  expect(f.status()).toBe("doing");
  expect(f.control.board().active[0]?.issue).toBe("ci");
  for (let i = 0; i < 9; i++) await f.control.tick();
  expect(f.ports.prepareCiRepair).toHaveBeenCalledWith("/work");
  expect(requests[1]).toContain("browser suite failed");
  expect(f.push).toHaveBeenCalledTimes(2);
  expect(f.status()).toBe("done");
});

test("a failed persisted transition never authorizes a push", async () => {
  const f = fixture();
  f.ports.save = async () => { if (f.runs[0]?.step === "push") throw new Error("storage offline"); };
  for (let i = 0; i < 12; i++) await f.control.tick();
  expect(f.push).not.toHaveBeenCalled();
  expect(f.control.board().status).toBe("unavailable");
});

test("questions release the worker, hand off in Kaneo and resume on an explicit answer", async () => {
  const f = fixture();
  let asked = false;
  const initial = f.control;
  f.ports.prompt = async () => {
    if (!asked) { asked = true; await initial.report("session", { kind: "question", detail: "Which behavior?" }); }
    else await initial.report("session", { kind: "ready" });
  };
  for (let i = 0; i < 3; i++) await initial.tick();
  expect(f.status()).toBe("review");
  expect(f.assignee()).toBe("human");
  expect(initial.board().active[0]?.issue).toBe("question");
  expect(z.json().safeParse(initial.board()).success).toBe(true);
  expect(JSON.stringify(initial.board())).not.toContain("Which behavior?");
  expect(await initial.answer("session", "Per project")).toBe(true);
  for (let i = 0; i < 9; i++) await initial.tick();
  expect(f.status()).toBe("done");
});
