// @vitest-environment jsdom
import { AppShell, MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PluginUI } from "@manuelselch/pi-sdk/plugins";
import type { ReactNode } from "react";
import { PluginProvider } from "../../../../app/plugins/PluginProvider.js";
import type { Tab } from "../../../../types/view-types.js";
import { InboxHeader } from "../components/InboxHeader.js";

vi.mock("../../../../app/plugins/SidePanelProvider.js", () => ({ SidePanelToggle: () => <button aria-label="Toggle side panel" /> }));
afterEach(cleanup);

const contributions: PluginUI<ReactNode> = {
  Provider: ({ children }) => children,
  contributions: [
    { id: "worktrees.context", placement: "session.header-context", Component: () => <span>feature/context</span> },
    { id: "worktrees.create", placement: "session.header-actions", label: "New in worktree", Component: () => <button aria-label="New in worktree">+</button> },
  ],
};

function renderHeader(ui?: PluginUI<ReactNode>) {
  const session: Tab = { sessionId: "runtime", sessionPath: "/saved", title: "Conversation", projectPath: "/project", projectName: "Project", status: "idle" };
  const plugins = ui ? [{ id: "worktrees", ui }] : [];
  render(
    <MantineProvider>
      <PluginProvider plugins={plugins} host={{
        sessions: [], activeSessionId: "runtime", connected: true,
        request: vi.fn(), createSession: vi.fn(), focusSession: vi.fn(), focusComposer: vi.fn(), openQuickSwitcher: vi.fn(),
        useOverlayFocus: () => ({ returnFocus: false, onExitTransitionEnd: vi.fn() }),
      }}>
        <AppShell>
          <InboxHeader session={session} title="Conversation" branch={undefined} opened disabled={false} pending={false} saved
            onToggle={vi.fn()} onPark={vi.fn()} onArchive={vi.fn()} onCloseView={vi.fn()} />
        </AppShell>
      </PluginProvider>
    </MantineProvider>,
  );
}

it("replaces the default title fragment with a contributed header context", () => {
  renderHeader(contributions);

  expect(screen.getByText("feature/context", { exact: true })).toBeTruthy();
  expect(screen.queryByText("Conversation", { exact: true })).toBeNull();
});

it("keeps Close beside the contributed context and appends contributed actions after Archive", () => {
  renderHeader(contributions);

  const labels = screen.getAllByRole("button").map(button => button.getAttribute("aria-label"));
  expect(labels).toEqual([
    "Sessions", "Close current session view", "Move current session to Later", "Archive current session", "New in worktree", "Toggle side panel",
  ]);
  const context = screen.getByText("feature/context", { exact: true });
  const close = screen.getByRole("button", { name: "Close current session view" });
  expect(close.parentElement?.contains(context)).toBe(true);
});

it("falls back to the default title fragment without a header context contribution", () => {
  renderHeader();

  expect(screen.getByText("Conversation", { exact: true })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "New in worktree" })).toBeNull();
});
