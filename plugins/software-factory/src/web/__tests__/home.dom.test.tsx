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
    approveRun={vi.fn()} setPaused={vi.fn()} recheckCi={vi.fn()} openSession={vi.fn()} reloadQueue={vi.fn()} retryChecks={vi.fn()}/></MantineProvider>);

  const graph = screen.getByRole("region", { name: "Factory map" });
  expect(graph.tabIndex).toBe(0);
  const syncButton = within(graph).getByRole("button", { name: "Filter by Sync with main (1 run)" });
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
  const question = { ...run, id: "question", ticket: "ASK", issue: "question", phase: "Working", sessionPath: "/saved/session" } as const;
  const retryRun = { ...run, id: "retry", ticket: "RETRY", issue: "review", phase: "Local checks", canRetryChecks: true } as const;
  const alpha = repo("alpha", [question, retryRun, { ...run, id: "reply", ticket: "REPLY", phase: "Working", issue: undefined, replyQueued: true }]);
  const openSession = vi.fn(), retryChecks = vi.fn(async () => false);
  render(<MantineProvider env="test"><FactoryHomeBoard snapshot={{ status: "ready", repositories: [alpha] }}
    approveRun={vi.fn()} setPaused={vi.fn()} recheckCi={vi.fn()} openSession={openSession} reloadQueue={vi.fn()} retryChecks={retryChecks}/></MantineProvider>);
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
    approveRun={vi.fn()} setPaused={vi.fn()} recheckCi={vi.fn()} openSession={vi.fn()} retryChecks={vi.fn()} reloadQueue={reloadQueue}/></MantineProvider>);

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

test("Home directs approvals to a reachable session and otherwise approves only the scoped revision", async () => {
  const approvalRevision = "9dad8a0d-712a-4a14-9fde-4deb9d5a91af";
  const approveRun = vi.fn().mockResolvedValue(false);
  const openSession = vi.fn();
  const linked = { ...run, id: "linked", ticket: "LINKED", approvalRevision, sessionPath: "/saved/session" };
  const alpha = repo("alpha", [{ ...run, approvalRevision }, linked]);
  const beta = repo("beta", [{ ...run, phase: "Working", issue: "ci", returnedFrom: "CI on main" }]);
  const gamma = repo("gamma", [{ ...run, approvalRevision }], "unavailable");
  render(<MantineProvider env="test"><FactoryHomeBoard snapshot={{ status: "ready", repositories: [beta, alpha, gamma] }} approveRun={approveRun} setPaused={vi.fn()} recheckCi={vi.fn()} openSession={openSession} reloadQueue={vi.fn()} retryChecks={vi.fn()}/></MantineProvider>);

  const lanes = screen.getAllByRole("article");
  expect(lanes.map(lane => lane.getAttribute("aria-label"))).toEqual(["example/alpha TASK-1", "example/alpha LINKED", "example/gamma TASK-1", "example/beta TASK-1"]);
  expect(within(lanes[3]!).getByText("Fixing main CI failure")).toBeDefined();
  expect(within(lanes[0]!).queryByText("Fixing main CI failure")).toBeNull();
  expect(screen.getByText("example/gamma is unavailable.")).toBeDefined();
  expect(within(lanes[2]!).queryByRole("button", { name: /^Approve run/ })).toBeNull();
  expect(within(lanes[1]!).queryByRole("button", { name: /^Approve run/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open session: LINKED" }));
  expect(openSession).toHaveBeenCalledWith(linked);
  fireEvent.click(screen.getByRole("button", { name: "Approve run: TASK-1" }));
  expect(approveRun).toHaveBeenCalledExactlyOnceWith(alpha, run.id, approvalRevision);
  expect(await screen.findByText("Could not approve this run.")).toBeDefined();

  fireEvent.click(screen.getByRole("combobox", { name: "Repository" }));
  fireEvent.click(screen.getByRole("option", { name: "example/beta" }));
  expect(screen.getByRole("article", { name: "example/beta TASK-1" })).toBeDefined();
  expect(screen.queryByRole("article", { name: "example/alpha TASK-1" })).toBeNull();
});

test("maps branch CI separately from CI on main and offers recheck without a session link", async () => {
  const recheckCi = vi.fn().mockResolvedValue(false);
  const branch = { ...run, id: "branch", ticket: "BRANCH", phase: "Branch CI", issue: undefined, canRecheckCi: true,
    featureBranch: "factory/branch", branchCiStatus: "failed" } as const;
  const main = { ...run, id: "main", ticket: "MAIN", phase: "CI on main", issue: undefined } as const;
  const alpha = repo("alpha", [branch, main]);
  render(<MantineProvider env="test"><FactoryHomeBoard snapshot={{ status: "ready", repositories: [alpha] }}
    approveRun={vi.fn()} setPaused={vi.fn()} recheckCi={recheckCi} openSession={vi.fn()} reloadQueue={vi.fn()} retryChecks={vi.fn()}/></MantineProvider>);

  expect(screen.getByRole("button", { name: "Filter by CI on main (1 run)" })).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Filter by Branch CI (1 run)" }));
  expect(screen.queryByRole("article", { name: "example/alpha MAIN" })).toBeNull();
  expect(screen.getByText("Branch CI: Failed")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Recheck CI: BRANCH" }));

  expect(recheckCi).toHaveBeenCalledExactlyOnceWith(alpha, branch.id);
  expect(await screen.findByText("Could not recheck CI.")).toBeDefined();
});
