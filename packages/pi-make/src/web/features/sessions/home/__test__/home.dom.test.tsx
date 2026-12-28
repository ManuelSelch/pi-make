// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { useLayoutEffect } from "react";
import type { PluginHomeSectionProps } from "@manuelselch/pi-sdk/plugins";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Home } from "../components/Home.js";

afterEach(cleanup);

it.each([false, true])("shows the Home masthead with and without activity (%s)", hasActivity => {
  render(<MantineProvider><Home>{hasActivity && <section aria-label="Ready">Ready conversations</section>}</Home></MantineProvider>);
  const home = screen.getByRole("region", { name: "Session activity" });
  expect(home.contains(screen.getByRole("heading", { level: 1, name: "Let’s cook" }))).toBe(true);
  expect(home.contains(screen.getByRole("img", { name: "Pi Make" }))).toBe(true);
  expect(Boolean(screen.queryByRole("region", { name: "Ready" }))).toBe(hasActivity);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "New session" })).toBeNull();
});

it("opens a contributed Home tab without replacing Activity", () => {
  render(<MantineProvider><Home tabs={[{ id: "factory.home", placement: "home.tab", label: "Factory", Icon: () => null, Component: () => <p>Factory runs</p> }]}>
    <p>Session activity</p>
  </Home></MantineProvider>);

  expect(screen.getByRole("tab", { name: "Activity", selected: true })).toBeDefined();
  expect(screen.queryByText("Factory runs")).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Factory" }));
  expect(screen.getByRole("tabpanel", { name: "Factory" }).textContent).toBe("Factory runs");
  fireEvent.click(screen.getByRole("tab", { name: "Activity" }));
  expect(screen.getByRole("tabpanel", { name: "Activity" }).textContent).toBe("Session activity");
});

it("shows Activity and a contributed Home section together without switching views", () => {
  render(<MantineProvider><Home sections={[{ id: "factory.home", placement: "home.section", Component: () => <section aria-label="Factory">Factory runs</section> }]}>
    <section aria-label="Ready">Ready conversations</section>
  </Home></MantineProvider>);

  expect(screen.getByRole("heading", { name: "Activity" })).toBeDefined();
  expect(screen.getByRole("region", { name: "Ready" })).toBeDefined();
  expect(screen.getByRole("region", { name: "Factory" })).toBeDefined();
  expect(screen.queryByRole("tablist")).toBeNull();
});

it("places Sessions before a leading Home section without adding a tab", () => {
  render(<MantineProvider><Home sections={[{ id: "factory.home", placement: "home.section", layout: "lead", Component: () => <section aria-label="Tiny Software Factory">Factory runs</section> }]}>
    <p>Ready conversations</p>
  </Home></MantineProvider>);
  const factory = screen.getByRole("region", { name: "Tiny Software Factory" });
  const activity = screen.getByRole("region", { name: "Session activity" });
  expect(activity.compareDocumentPosition(factory) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("tablist")).toBeNull();
});

it("releases Home session claims when their contribution disappears", () => {
  function Factory({ setClaimedSessions }: PluginHomeSectionProps) {
    useLayoutEffect(() => { setClaimedSessions([{ sessionId: "linked" }]); }, [setClaimedSessions]);
    return <p>Factory runs</p>;
  }
  const view = (show: boolean) => <MantineProvider><Home sections={show ? [{
    id: "factory.home", placement: "home.section", layout: "lead", Component(props) { return <Factory {...props}/>; },
  }] : []} renderActivity={({ claimedSessions }) => <p>{claimedSessions.length ? "Independent sessions" : "All sessions"}</p>}/></MantineProvider>;
  const { rerender } = render(view(true));
  expect(screen.getByText("Independent sessions")).toBeDefined();
  rerender(view(false));
  expect(screen.getByText("All sessions")).toBeDefined();
});

it("retains plugin Home commands without a generic session action", () => {
  const run = vi.fn();
  render(<MantineProvider><Home commands={[{
    id: "worktrees.create", name: "New worktree", description: "Open the worktree launcher", placements: ["home"], run,
  }]} /></MantineProvider>);

  fireEvent.click(screen.getByRole("button", { name: "New worktree" }));
  expect(run).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "New session" })).toBeNull();
});
