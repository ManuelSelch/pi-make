// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Board, HomeBoard } from "../../contract.js";
import { FactoryHomeBoard } from "../HomeBoard.js";

const run = { id: "same-id", ticket: "TASK-1", title: "Update filters", phase: "Approval", since: 0, issue: "approval" } as const;
function repo(name: string, active: Board["active"], status: Board["status"] = "ready"): HomeBoard["repositories"][number] {
  return { repositoryId: name, repository: `example/${name}`, board: { branch: "main", status, active, queue: [], recent: [] } };
}
beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("shows branches only on affected runs and scopes review from Home", () => {
  const openReview = vi.fn();
  const alpha = repo("alpha", [run]);
  const beta = repo("beta", [{ ...run, phase: "Implementing", issue: "ci", returnedFrom: "CI on main" }]);
  const gamma = repo("gamma", [run], "unavailable");
  render(<MantineProvider env="test"><FactoryHomeBoard snapshot={{ status: "ready", repositories: [beta, alpha, gamma] }} openReview={openReview} openSession={vi.fn()} retryChecks={vi.fn()}/></MantineProvider>);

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
