// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PiClient } from "@manuelselch/pi-sdk";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Board } from "../../contract.js";
import { FactoryHomeBoard } from "../HomeBoard.js";
import { FactorySessionRun } from "../SessionRun.js";

const run = { id: "one", ticket: "TASK-1", title: "Update filters", phase: "Implementing", since: Date.now(), sessionId: "pi-session" } as const;
const board = (active: Board["active"]): Board => ({ status: "ready", branch: "main", queue: [], recent: [], active });
const hostWith = (methods: Record<string, unknown>) => ({
  request: async (invoke: (client: PiClient) => unknown) => invoke({ plugin: () => methods } as unknown as PiClient),
}) as Pick<PluginUIHost, "request"> as PluginUIHost;
function sessionView(active: Board["active"][number], host = hostWith({}), refresh = vi.fn()) {
  return <MantineProvider env="test"><FactorySessionRun snapshot={{ status: "ready", run: active }} host={host} sessionId="pi-session" refresh={refresh}/></MantineProvider>;
}
beforeEach(() => {
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("questions and queued replies are shown in the owning transcript without review actions", () => {
  const { rerender } = render(sessionView({ ...run, issue: "question" }));
  expect(screen.getByText("The agent is waiting for your reply.")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Review candidate" })).toBeNull();
  rerender(sessionView({ ...run, replyQueued: true }));
  expect(screen.getByText("Reply queued")).toBeDefined();
  rerender(sessionView(run));
  expect(screen.queryByText("Reply queued")).toBeNull();
  expect(screen.getByText("Implement")).toBeDefined();
});

test("approval is available only through the revision-bound candidate review", async () => {
  const revision = "9dad8a0d-712a-4a14-9fde-4deb9d5a91af";
  const review = vi.fn(async () => ({ id: run.id, ticket: run.ticket, revision, sha: "a".repeat(40), base: "b".repeat(40), target: "main", patch: "+ change" }));
  const approve = vi.fn(async () => true);
  render(sessionView({ ...run, phase: "Approval", issue: "approval" }, hostWith({ review, approve })));
  expect(screen.queryByRole("button", { name: "Approve push" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Review candidate" }));
  const modal = within(screen.getByRole("dialog", { name: "Review before push" }));
  expect(await modal.findByText("+ change")).toBeDefined();
  expect(review).toHaveBeenCalledWith({ sessionId: "pi-session", id: run.id });
  expect(approve).not.toHaveBeenCalled();
  fireEvent.click(modal.getByRole("button", { name: "Approve push" }));
  expect(approve).toHaveBeenCalledWith({ sessionId: "pi-session", id: run.id, revision });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("a saved pre-push check handoff offers retry, not push approval", async () => {
  const retryChecks = vi.fn().mockResolvedValue(false);
  const refresh = vi.fn();
  render(sessionView({ ...run, phase: "Local checks", issue: "review", canRetryChecks: true }, hostWith({ "retry-checks": retryChecks }), refresh));
  fireEvent.click(screen.getByRole("button", { name: "Retry local checks" }));
  expect(retryChecks).toHaveBeenCalledWith({ sessionId: "pi-session", id: run.id });
  expect(await screen.findByText("Could not queue local checks.")).toBeDefined();
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "Review candidate" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Local log" })).toBeNull();
});

test("cancel and remove are separate confirmations and cancelled history links to the session", async () => {
  const cancel = vi.fn().mockResolvedValue(true);
  const runAction = vi.fn().mockResolvedValue(true);
  const openSession = vi.fn();
  const active = { ...run, phase: "Approval" as const, issue: "approval" as const };
  const { rerender } = render(sessionView(active, hostWith({ "cancel-run": cancel })));
  fireEvent.click(screen.getByRole("button", { name: `Run actions: ${run.ticket}` }));
  expect(screen.queryByRole("menuitem", { name: "Remove from history" })).toBeNull();
  fireEvent.click(screen.getByRole("menuitem", { name: "Cancel run" }));
  expect(cancel).not.toHaveBeenCalled();
  let dialog = within(screen.getByRole("dialog", { name: "Cancel run?" }));
  fireEvent.click(dialog.getByRole("button", { name: "Keep run" }));
  expect(cancel).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: `Run actions: ${run.ticket}` }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Cancel run" }));
  dialog = within(screen.getByRole("dialog", { name: "Cancel run?" }));
  fireEvent.click(dialog.getByRole("button", { name: "Cancel run" }));
  expect(cancel).toHaveBeenLastCalledWith({ sessionId: "pi-session", id: run.id });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  const repo = { repositoryId: "alpha", repository: "example/alpha", board: { ...board([]), recent: [{ id: run.id, ticket: run.ticket, title: run.title, since: 0, outcome: "cancelled" as const, sessionPath: "/saved", pushOutcome: "published" as const, canRestart: true }] } };
  rerender(<MantineProvider env="test"><FactoryHomeBoard snapshot={{ status: "ready", repositories: [repo] }} runAction={runAction}
    openSession={openSession} openReview={vi.fn()} reloadQueue={vi.fn()} retryChecks={vi.fn()}/></MantineProvider>);
  fireEvent.click(screen.getByRole("button", { name: /Run history/ }));
  expect(screen.getByText("Cancelled")).toBeDefined();
  expect(screen.getByText("Push reached main. Remote CI was not stopped.")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: `Open session: ${run.ticket}` }));
  expect(openSession).toHaveBeenCalledWith(expect.objectContaining({ sessionPath: "/saved" }));
  fireEvent.click(screen.getByRole("button", { name: /Run actions: .*TASK-1/ }));
  expect(screen.queryByRole("menuitem", { name: "Cancel run" })).toBeNull();
  expect(screen.getByRole("menuitem", { name: "Restart run" })).toBeDefined();
  fireEvent.click(screen.getByRole("menuitem", { name: "Remove from history" }));
  expect(runAction).not.toHaveBeenCalled();
  dialog = within(screen.getByRole("dialog", { name: "Remove from history?" }));
  fireEvent.click(dialog.getByRole("button", { name: "Remove from history" }));
  expect(runAction).toHaveBeenCalledWith(repo, "remove-run", run.id);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
