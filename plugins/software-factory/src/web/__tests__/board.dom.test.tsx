// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PiClient } from "@manuelselch/pi-sdk";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Board } from "../../contract.js";
import { FactorySessionRun } from "../SessionRun.js";

const run = { id: "one", ticket: "TASK-1", title: "Update filters", phase: "Working", since: Date.now(), sessionId: "pi-session" } as const;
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

test("questions and queued replies are shown in the owning transcript without approval", () => {
  const { rerender } = render(sessionView({ ...run, issue: "question" }));
  expect(screen.getByText("The agent is waiting for your reply.")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Approve run" })).toBeNull();
  rerender(sessionView({ ...run, replyQueued: true }));
  expect(screen.getByText("Reply queued")).toBeDefined();
  rerender(sessionView(run));
  expect(screen.queryByText("Reply queued")).toBeNull();
  expect(screen.getByText("Working")).toBeDefined();
});

test("direct approval uses the revision shown in the owning transcript", async () => {
  const revision = "9dad8a0d-712a-4a14-9fde-4deb9d5a91af";
  const approve = vi.fn().mockResolvedValue(false);
  const refresh = vi.fn();
  const active = { ...run, phase: "Approval", issue: "approval" } as const;
  const host = hostWith({ approve });
  const { rerender } = render(sessionView(active, host, refresh));
  expect(screen.queryByRole("button", { name: "Approve run" })).toBeNull();
  rerender(sessionView({ ...active, approvalRevision: revision }, host, refresh));

  fireEvent.click(screen.getByRole("button", { name: "Approve run" }));

  expect(approve).toHaveBeenCalledExactlyOnceWith({ sessionId: "pi-session", id: run.id, revision });
  expect(await screen.findByText("Could not approve this run.")).toBeDefined();
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("pauses and resumes the run from its session menu", async () => {
  const pause = vi.fn().mockResolvedValue(true);
  const refresh = vi.fn();
  const host = hostWith({ "pause-run": pause });
  const active = { ...run, canPause: true };
  const { rerender } = render(sessionView(active, host, refresh));

  fireEvent.click(screen.getByRole("button", { name: `Run actions: ${run.ticket}` }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Pause run" }));

  expect(pause).toHaveBeenLastCalledWith({ sessionId: "pi-session", id: run.id, paused: true });
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  rerender(sessionView({ ...active, paused: true }, host, refresh));
  expect(screen.getByText("Paused")).toBeDefined();

  fireEvent.click(screen.getByRole("button", { name: `Run actions: ${run.ticket}` }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Resume run" }));

  expect(pause).toHaveBeenLastCalledWith({ sessionId: "pi-session", id: run.id, paused: false });
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
});

test("rechecks CI for the owning run and distinguishes branch and main checks", async () => {
  const recheck = vi.fn().mockResolvedValue(true);
  const refresh = vi.fn();
  render(sessionView({ ...run, phase: "Branch CI", featureBranch: "factory/task-1", branchCiStatus: "failed",
    branchCiUrl: "https://example.test/branch", ciUrl: "https://example.test/main", canRecheckCi: true }, hostWith({ "recheck-ci": recheck }), refresh));

  expect(screen.getByText("factory/task-1")).toBeDefined();
  expect(screen.getByRole("link", { name: "Branch CI: Failed" }).getAttribute("href")).toBe("https://example.test/branch");
  expect(screen.getByRole("link", { name: "CI on main" }).getAttribute("href")).toBe("https://example.test/main");
  fireEvent.click(screen.getByRole("button", { name: "Recheck CI" }));

  expect(recheck).toHaveBeenCalledExactlyOnceWith({ sessionId: "pi-session", id: run.id });
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
});

test("the owning transcript shows paused recovery and separates approval from verification", () => {
  render(sessionView({ ...run, issue: "paused", approved: true, localChecks: {
    mode: "incremental", suites: [{ name: "unit", status: "passed" }, { name: "lint", status: "reused" }, { name: "browser", status: "skipped" }],
  } }));
  expect(screen.getByText(/Paused — continue in session/)).toBeDefined();
  expect(screen.getByText("Run approved")).toBeDefined();
  expect(screen.getByText("Local checks (changes since the last successful check): Ran (passed): unit; Reused (unaffected, previously passed): lint; Skipped (unaffected): browser")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Approve run" })).toBeNull();
});

test("a saved pre-push check handoff offers retry, not push approval", async () => {
  const retryChecks = vi.fn().mockResolvedValue(false);
  const refresh = vi.fn();
  render(sessionView({ ...run, phase: "Local checks", issue: "review", canRetryChecks: true }, hostWith({ "retry-checks": retryChecks }), refresh));
  fireEvent.click(screen.getByRole("button", { name: "Retry local checks" }));
  expect(retryChecks).toHaveBeenCalledWith({ sessionId: "pi-session", id: run.id });
  expect(await screen.findByText("Could not queue local checks.")).toBeDefined();
  expect(refresh).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "Approve run" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Local log" })).toBeNull();
});

test("cancelling from the transcript requires confirmation", async () => {
  const cancel = vi.fn().mockResolvedValue(true);
  const active = { ...run, phase: "Approval" as const, issue: "approval" as const };
  render(sessionView(active, hostWith({ "cancel-run": cancel })));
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
});
