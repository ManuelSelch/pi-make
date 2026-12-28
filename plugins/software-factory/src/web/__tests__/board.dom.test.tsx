// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

test("an interrupted turn is surfaced in Needs attention with a link to continue in the same session", () => {
  const openSession = vi.fn();
  render(<MantineProvider env="test"><FactoryBoard board={board([{ ...run, issue: "paused", reason: "Paused — continue in session." }])} openSession={openSession}/></MantineProvider>);
  expect(screen.getByText("Needs attention")).not.toBeNull();
  expect(screen.getByText("Paused — continue in session.")).not.toBeNull();
  expect(screen.getByText("Worker idle")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open session to continue" }));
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
  expect(screen.queryByRole("button", { name: "Approve run" })).toBeNull();
});

test("a saved pre-push check handoff offers retry, not push approval", () => {
  const retryChecks = vi.fn().mockResolvedValue(true);
  render(<MantineProvider env="test"><FactoryBoard board={board([{ ...run, phase: "Local checks", issue: "review", canRetryChecks: true }])} retryChecks={retryChecks}/></MantineProvider>);

  fireEvent.click(screen.getByRole("button", { name: "Retry local checks" }));

  expect(retryChecks).toHaveBeenCalledWith("one");
  expect(screen.queryByRole("button", { name: "Review changes" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Approve run" })).toBeNull();
});

test("shows which suites ran, were reused or skipped separately from approval", () => {
  render(<MantineProvider env="test"><FactoryBoard board={board([{ ...run, approved: true, phase: "CI on main", localChecks: {
    mode: "incremental", suites: [{ name: "unit", status: "passed" }, { name: "lint", status: "reused" }, { name: "browser", status: "skipped" }],
  } }])}/></MantineProvider>);

  expect(screen.getByText("Run approved")).not.toBeNull();
  expect(screen.getByText("Local checks (changes since the last successful check): Ran (passed): unit; Reused (unaffected, previously passed): lint; Skipped (unaffected): browser")).not.toBeNull();
});

test("local retry uses the graph, not a local-log button or duplicate state label", () => {
  render(<MantineProvider env="test"><FactoryBoard board={board([{ ...run, issue: "local" }])}/></MantineProvider>);
  expect(screen.getByText("Local checks fail").closest('[data-active="true"]')).not.toBeNull();
  expect(screen.queryByRole("button", { name: "Local log" })).toBeNull();
  expect(screen.getAllByText("Implementing")).toHaveLength(1);
});

test("cancel and remove are separate confirmations and cancelled history links to the session", async () => {
  const runAction = vi.fn().mockResolvedValue(true);
  const openSession = vi.fn();
  const active = { ...run, phase: "Approval" as const, issue: "approval" as const };
  const view = (snapshot: Board) => <MantineProvider env="test"><FactoryBoard board={snapshot} runAction={runAction} openSession={openSession}/></MantineProvider>;
  const { rerender } = render(view(board([active])));

  fireEvent.click(screen.getByRole("button", { name: `Run actions: ${run.ticket}` }));
  expect(screen.queryByRole("menuitem", { name: "Remove from history" })).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Cancel run" }));
  expect(runAction).not.toHaveBeenCalled();
  let dialog = within(screen.getByRole("dialog", { name: "Cancel run?" }));
  fireEvent.click(dialog.getByRole("button", { name: "Keep run" }));
  expect(runAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: `Run actions: ${run.ticket}` }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Cancel run" }));
  dialog = within(screen.getByRole("dialog", { name: "Cancel run?" }));
  fireEvent.click(dialog.getByRole("button", { name: "Cancel run" }));
  expect(runAction).toHaveBeenLastCalledWith("cancel-run", run.id);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  rerender(view({ ...board([]), recent: [{ id: run.id, ticket: run.ticket, title: run.title, since: 0, outcome: "cancelled", sessionPath: "/saved", pushOutcome: "published", canRestart: true }] }));
  expect(screen.getByText("Cancelled")).not.toBeNull();
  expect(screen.getByText("Push reached main. Remote CI was not stopped.")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: `Open session: ${run.ticket}` }));
  expect(openSession).toHaveBeenCalledWith(expect.objectContaining({ sessionPath: "/saved" }));
  fireEvent.click(screen.getByRole("button", { name: `Run actions: ${run.ticket}` }));
  expect(screen.queryByRole("menuitem", { name: "Cancel run" })).toBeNull();
  expect(screen.getByRole("menuitem", { name: "Restart run" })).not.toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Remove from history" }));
  expect(runAction).toHaveBeenCalledTimes(1);
  dialog = within(screen.getByRole("dialog", { name: "Remove from history?" }));
  fireEvent.click(dialog.getByRole("button", { name: "Remove from history" }));
  expect(runAction).toHaveBeenLastCalledWith("remove-run", run.id);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
