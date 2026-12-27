// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Board } from "../../contract.js";
import { FactoryBoard } from "../Board.js";

const run = { id: "one", ticket: "TASK-1", title: "Update filters", phase: "Implementing", since: Date.now(), sessionId: "pi-session" } as const;
const board = (active: Board["active"]): Board => ({ status: "ready", branch: "main", queue: [], recent: [], active });
beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("question state moves the active dot above Implementing and links only to the session", () => {
  const openSession = vi.fn();
  render(<MantineProvider env="test"><FactoryBoard board={board([{ ...run, issue: "question" }])} openSession={openSession}/></MantineProvider>);
  const steps = within(screen.getByRole("list", { name: "Run progress" }));
  expect(steps.getByText("Blocked").closest('[aria-current="step"]')).not.toBeNull();
  expect(steps.getByText("Implementing").closest('[aria-current="step"]')).toBeNull();
  expect(screen.queryByText("Agent question")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open session to answer" }));
  expect(openSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "pi-session" }));
});

test("a queued reply replaces the blocked step, then the same run shows Implementing", () => {
  const view = (active: Board["active"]) => <MantineProvider env="test"><FactoryBoard board={board(active)}/></MantineProvider>;
  const { rerender } = render(view([{ ...run, replyQueued: true }]));
  expect(screen.getByText("Reply queued").closest('[aria-current="step"]')).not.toBeNull();
  expect(screen.getByText("Implementing").closest('[aria-current="step"]')).toBeNull();
  rerender(view([run]));
  expect(screen.queryByText("Reply queued")).toBeNull();
  expect(screen.getByText("Implementing").closest('[aria-current="step"]')).not.toBeNull();
});

test("a checked candidate waits in Approval and asks to open its review", () => {
  const openReview = vi.fn();
  render(<MantineProvider env="test"><FactoryBoard board={board([{ ...run, phase: "Approval", issue: "approval" }])} openReview={openReview}/></MantineProvider>);
  const steps = within(screen.getByRole("list", { name: "Run progress" }));
  expect(steps.getByText("Approval").closest('[aria-current="step"]')).not.toBeNull();
  expect(screen.getByText("Worker idle")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Review changes" }));
  expect(openReview).toHaveBeenCalledWith("one");
  expect(screen.queryByRole("button", { name: "Approve push" })).toBeNull();
});

test("a saved pre-push check handoff offers retry, not push approval", () => {
  const retryChecks = vi.fn().mockResolvedValue(true);
  render(<MantineProvider env="test"><FactoryBoard board={board([{ ...run, phase: "Local checks", issue: "review", canRetryChecks: true }])} retryChecks={retryChecks}/></MantineProvider>);

  fireEvent.click(screen.getByRole("button", { name: "Retry local checks" }));

  expect(retryChecks).toHaveBeenCalledWith("one");
  expect(screen.queryByRole("button", { name: "Review changes" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Approve push" })).toBeNull();
});

test("local retry uses the graph, not a local-log button or duplicate state label", () => {
  render(<MantineProvider env="test"><FactoryBoard board={board([{ ...run, issue: "local" }])}/></MantineProvider>);
  expect(screen.getByText("Local checks fail").closest('[data-active="true"]')).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Local log" })).toBeNull();
  expect(screen.getAllByText("Implementing")).toHaveLength(1);
});
