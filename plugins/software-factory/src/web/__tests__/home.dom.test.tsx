// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Board, HomeBoard } from "../../contract.js";
import { FactoryHomeBoard } from "../HomeBoard.js";
import { FactoryHomeOverview } from "../HomeOverview.js";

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

test("surfaces human handoffs and automated stages before opening the full workflow", () => {
  const question = { ...run, id: "question", ticket: "TASK-2", title: "Discuss mockup", issue: "question", phase: "Implementing", sessionPath: "/saved/session" } as const;
  const beta = repo("beta", [question, { ...run, id: "ci", phase: "CI on main", issue: undefined }]);
  const alpha = repo("alpha", [run]);
  const openReview = vi.fn(), openSession = vi.fn();
  render(<MantineProvider env="test"><FactoryHomeOverview snapshot={{ status: "ready", repositories: [alpha, beta] }} openReview={openReview} openSession={openSession} reloadQueue={vi.fn()} retryChecks={vi.fn()}/></MantineProvider>);

  const factory = screen.getByRole("region", { name: "Factory" });
  expect(within(factory).getByRole("listitem", { name: "Push / CI: 1 active, 0 need attention" })).toBeDefined();
  fireEvent.click(within(factory).getByRole("button", { name: /Review code: Update filters/ }));
  expect(openReview).toHaveBeenCalledWith(alpha, run);
  fireEvent.click(within(factory).getByRole("button", { name: /Open agent discussion: Discuss mockup/ }));
  expect(openSession).toHaveBeenCalledWith(question);
  expect(screen.queryByRole("combobox", { name: "Repository" })).toBeNull();
  fireEvent.click(within(factory).getByRole("button", { name: "Show full workflow", expanded: false }));
  expect(screen.getByRole("region", { name: "Active run graph" }).tabIndex).toBe(0);
  expect(screen.getByRole("combobox", { name: "Repository" })).toBeDefined();
});

test("keeps more handoffs in the full workflow and excludes unavailable repositories from the counts", async () => {
  const retryRun = { ...run, id: "retry", ticket: "RETRY", issue: "review", phase: "Local checks", canRetryChecks: true } as const;
  const extra = [1, 2, 3].map(id => ({ ...run, id: `review-${id}`, ticket: `REVIEW-${id}` }));
  const alpha = repo("alpha", [retryRun, ...extra]);
  const offline = repo("offline", [run], "unavailable");
  const retryChecks = vi.fn(async () => false);
  render(<MantineProvider env="test"><FactoryHomeOverview snapshot={{ status: "ready", repositories: [alpha, offline] }} openReview={vi.fn()} openSession={vi.fn()} reloadQueue={vi.fn()} retryChecks={retryChecks}/></MantineProvider>);

  const factory = screen.getByRole("region", { name: "Factory" });
  expect(within(factory).getByRole("listitem", { name: "Review: 3 active, 3 need attention" })).toBeDefined();
  expect(within(factory).getByText("example/offline is unavailable.")).toBeDefined();
  expect(within(factory).queryByRole("button", { name: /REVIEW-3/ })).toBeNull();
  fireEvent.click(within(factory).getByRole("button", { name: /Retry local checks:/ }));
  expect(await within(factory).findByText("Could not queue local checks.")).toBeDefined();
  expect(retryChecks).toHaveBeenCalledWith(alpha, retryRun);
  fireEvent.click(within(factory).getByRole("button", { name: "Show full workflow (1 more need you)" }));
  expect(screen.getByRole("button", { name: "Review changes: REVIEW-3" })).toBeDefined();
});

test("reports a queued reply in the compact Home and workflow, then shows Implementing", () => {
  const view = (replyQueued: boolean) => <MantineProvider env="test"><FactoryHomeOverview
    snapshot={{ status: "ready", repositories: [repo("alpha", [{ ...run, phase: "Implementing", issue: undefined, replyQueued }])] }}
    openReview={vi.fn()} openSession={vi.fn()} reloadQueue={vi.fn()} retryChecks={vi.fn()}/></MantineProvider>;
  const { rerender } = render(view(true));
  const summary = screen.getByRole("region", { name: "Factory" });
  expect(within(summary).getByRole("status").textContent).toBe("Reply queued");
  fireEvent.click(within(summary).getByRole("button", { name: "Show full workflow" }));
  expect(screen.getByRole("list", { name: "Run progress: Reply queued" })).toBeDefined();
  rerender(view(false));
  expect(screen.queryByText("Reply queued")).toBeNull();
  expect(screen.getByRole("list", { name: "Run progress: Implementing" })).toBeDefined();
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
