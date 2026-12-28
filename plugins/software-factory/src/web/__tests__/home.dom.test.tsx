// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Board, HomeBoard } from "../../contract.js";
import { FactoryHomeBoard } from "../HomeBoard.js";
import { claimedFactorySessions } from "../index.js";

const run = { id: "same-id", ticket: "TASK-1", title: "Update filters", phase: "Approval", since: 0, issue: "approval" } as const;
function repo(name: string, active: Board["active"], status: Board["status"] = "ready"): HomeBoard["repositories"][number] {
  return { repositoryId: name, repository: `example/${name}`, board: { branch: "main", status, active, queue: [], recent: [] } };
}
const scrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (scrollIntoView) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scrollIntoView);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

test("counts runs on one graph and filters the lists without changing the map", () => {
  const sync = { ...run, id: "sync", ticket: "TASK-2", title: "Sync filter branch", phase: "Merge", issue: undefined } as const;
  const checks = { ...run, id: "checks", ticket: "TASK-3", title: "Check project filter", phase: "Local checks", issue: undefined } as const;
  const alpha = repo("alpha", [run, sync, checks]);
  alpha.board.queue.push({ ...run, id: "queued", title: "Queued task" });
  alpha.board.recent.push({ ...run, id: "done", outcome: "done", title: "Finished task" });
  render(<MantineProvider env="test"><FactoryHomeBoard snapshot={{ status: "ready", repositories: [alpha] }}
    openReview={vi.fn()} openSession={vi.fn()} reloadQueue={vi.fn()} retryChecks={vi.fn()}/></MantineProvider>);

  const graph = screen.getByRole("region", { name: "Factory map" });
  expect(graph.tabIndex).toBe(0);
  const syncButton = within(graph).getByRole("button", { name: "Filter by Sync branch (1 run)" });
  expect(within(graph).queryByText("TASK-2")).toBeNull();
  expect(screen.getByRole("region", { name: "Queued" })).toBeDefined();
  expect(screen.queryByRole("region", { name: "Run history" })).toBeNull();
  expect(screen.queryByText("Finished task")).toBeNull();
  fireEvent.click(syncButton);
  expect(syncButton.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("article", { name: "example/alpha TASK-2" })).toBeDefined();
  expect(screen.queryByRole("article", { name: "example/alpha TASK-3" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Queued" })).toBeNull();
  fireEvent.click(within(graph).getByRole("button", { name: "Filter by Local checks (1 run)" }));
  expect(screen.getByRole("article", { name: "example/alpha TASK-3" })).toBeDefined();
  expect(screen.queryByRole("article", { name: "example/alpha TASK-2" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
  expect(screen.getAllByRole("article")).toHaveLength(3);
  expect(within(graph).queryByRole("heading", { name: "Done" })).toBeNull();
  expect(within(graph).getByText("Done").tagName).toBe("text");
  expect(within(graph).queryByRole("button", { name: /Filter by Done/ })).toBeNull();
  fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
  expect(screen.queryByRole("option", { name: "Run history" })).toBeNull();
});

test("opens the owning session and retains retries and replies without a session link", async () => {
  const question = { ...run, id: "question", ticket: "ASK", issue: "question", phase: "Implementing", sessionPath: "/saved/session" } as const;
  const retryRun = { ...run, id: "retry", ticket: "RETRY", issue: "review", phase: "Local checks", canRetryChecks: true } as const;
  const alpha = repo("alpha", [question, retryRun, { ...run, id: "reply", ticket: "REPLY", phase: "Implementing", issue: undefined, replyQueued: true }]);
  const openSession = vi.fn(), retryChecks = vi.fn(async () => false);
  render(<MantineProvider env="test"><FactoryHomeBoard snapshot={{ status: "ready", repositories: [alpha] }}
    openReview={vi.fn()} openSession={openSession} reloadQueue={vi.fn()} retryChecks={retryChecks}/></MantineProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Open session to answer: ASK" }));
  expect(openSession).toHaveBeenCalledWith(question);
  fireEvent.click(screen.getByRole("button", { name: "Retry local checks: RETRY" }));
  expect(await screen.findByText("Could not queue local checks.")).toBeDefined();
  expect(retryChecks).toHaveBeenCalledWith(alpha, retryRun);
  expect(screen.getByText("Reply queued")).toBeDefined();
});

test("claims only reachable active sessions from ready repositories", () => {
  const alpha = repo("alpha", [
    { ...run, id: "live", sessionId: "live-runtime" },
    { ...run, id: "saved", sessionPath: "/saved/factory.jsonl" },
    { ...run, id: "stale", sessionId: "stale-runtime" },
  ]);
  alpha.board.recent = [{ ...run, id: "finished", outcome: "done", sessionPath: "/saved/finished.jsonl" }];
  const offline = repo("offline", [{ ...run, sessionPath: "/saved/offline.jsonl" }], "unavailable");
  const host = { sessions: [{ sessionId: "live-runtime", status: "idle" as const }], openSavedSession: vi.fn() };
  const snapshot = { status: "ready" as const, repositories: [alpha, offline] };
  expect(claimedFactorySessions(snapshot, host)).toEqual([
    { sessionId: "live-runtime", sessionPath: undefined },
    { sessionId: undefined, sessionPath: "/saved/factory.jsonl" },
  ]);
  expect(claimedFactorySessions({ ...snapshot, status: "unavailable" }, host)).toEqual([]);
  expect(claimedFactorySessions(snapshot, { sessions: [], openSavedSession: undefined })).toEqual([]);
});

test("reloads only the selected repository and shows a retryable failure", async () => {
  const reloadQueue = vi.fn(async () => false);
  render(<MantineProvider env="test"><FactoryHomeBoard snapshot={{ status: "ready", repositories: [repo("alpha", []), repo("beta", [])] }}
    openReview={vi.fn()} openSession={vi.fn()} retryChecks={vi.fn()} reloadQueue={reloadQueue}/></MantineProvider>);

  const reload = screen.getByRole<HTMLButtonElement>("button", { name: "Reload Factory queue" });
  expect(reload.disabled).toBe(true);
  expect(reloadQueue).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("combobox", { name: "Repository" }));
  fireEvent.click(screen.getByRole("option", { name: "example/beta" }));
  fireEvent.click(reload);

  expect(reloadQueue).toHaveBeenCalledExactlyOnceWith("beta");
  expect(await screen.findByText("Could not reload the Factory queue. Try again later.")).toBeDefined();
  expect(reload.disabled).toBe(false);
});

test("shows branches only on affected runs and scopes review from Home", () => {
  const openReview = vi.fn();
  const alpha = repo("alpha", [run]);
  const beta = repo("beta", [{ ...run, phase: "Implementing", issue: "ci", returnedFrom: "CI on main" }]);
  const gamma = repo("gamma", [run], "unavailable");
  render(<MantineProvider env="test"><FactoryHomeBoard snapshot={{ status: "ready", repositories: [beta, alpha, gamma] }} openReview={openReview} openSession={vi.fn()} reloadQueue={vi.fn()} retryChecks={vi.fn()}/></MantineProvider>);

  const lanes = screen.getAllByRole("article");
  expect(lanes.map(lane => lane.getAttribute("aria-label"))).toEqual(["example/alpha TASK-1", "example/gamma TASK-1", "example/beta TASK-1"]);
  expect(within(lanes[2]!).getByText("Fixing CI failure")).toBeDefined();
  expect(within(lanes[0]!).queryByText("Fixing CI failure")).toBeNull();
  expect(screen.getByText("example/gamma is unavailable.")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Review changes: TASK-1" }));
  expect(openReview).toHaveBeenCalledWith(alpha, run);

  fireEvent.click(screen.getByRole("combobox", { name: "Repository" }));
  fireEvent.click(screen.getByRole("option", { name: "example/beta" }));
  expect(screen.getByRole("article", { name: "example/beta TASK-1" })).toBeDefined();
  expect(screen.queryByRole("article", { name: "example/alpha TASK-1" })).toBeNull();
});
