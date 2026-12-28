// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InboxPage, type InboxPageProps } from "../components/InboxPage.js";

afterEach(cleanup);
const props = (): InboxPageProps => ({
  rows: [
    { key: "blocked", sessionId: "blocked", title: "Decision", primaryLabel: "Decision", project: "Pi", status: "blocked" },
    { key: "idle", path: "/saved", title: "Review", primaryLabel: "feature", worktreeLabel: "feature", project: "Pi", branch: "feature", status: "idle" },
    { key: "running", sessionId: "running", title: "Background", primaryLabel: "Background", project: "Pi", status: "running" },
  ],
  later: [{ key: "later", path: "/later", title: "Parked", primaryLabel: "Parked", project: "Pi", status: "idle" }],
  pending: false, laterOpen: false, onLaterToggle: vi.fn(), onOpen: vi.fn(), onPark: vi.fn(), onArchive: vi.fn(),
});

it("keeps the Home session strip compact and retains Later actions", () => {
  const p = props();
  const ready = Array.from({ length: 4 }, (_, n) => ({ ...p.rows[1]!, key: `ready-${n}`, title: `Ready ${n}` }));
  render(<MantineProvider><InboxPage {...p} compact rows={ready}/></MantineProvider>);
  expect(screen.getByRole("heading", { name: "Sessions" })).toBeDefined();
  expect(screen.getByRole("tab", { name: /Ready/, selected: true })).toBeDefined();
  expect(screen.queryByRole("button", { name: "Open Ready 3" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show all 4" }));
  expect(screen.getByRole("button", { name: "Open Ready 3" })).toBeDefined();
  fireEvent.click(screen.getByRole("tab", { name: /Later/ }));
  fireEvent.click(screen.getByRole("button", { name: "Resume Parked" }));
  expect(p.onOpen).toHaveBeenCalledWith(p.later[0], true);
});

it("shows Blocked and Ready cards and keeps Working and Later collapsed", () => {
  const p = props();
  render(<MantineProvider><InboxPage {...p} /></MantineProvider>);

  expect(screen.queryByRole("heading", { name: "Inbox" })).toBeNull();
  expect(screen.getAllByRole("region").map(region => region.getAttribute("aria-label"))).toEqual(["Blocked", "Ready", "Working", "Later"]);
  expect(within(screen.getByRole("region", { name: "Working" })).queryByRole("button", { name: "Open Background" })).toBeNull();
  expect(screen.getByRole("button", { name: /^Working/ }).getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: /^Working/ }));
  fireEvent.click(within(screen.getByRole("region", { name: "Working" })).getByRole("button", { name: "Open Background" }));
  expect(p.onOpen).toHaveBeenCalledWith(p.rows[2], false);
  expect(screen.queryByRole("button", { name: "Archive Background" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Resume Parked" })).toBeNull();
  expect(screen.getByRole("button", { name: /^Later/ }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: "Move Decision to Later" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Archive Decision" })).toBeNull();
  expect(screen.getByRole("button", { name: "Move Review to Later" })).toHaveProperty("disabled", false);

  fireEvent.click(screen.getByRole("button", { name: "Open Review" }));
  expect(p.onOpen).toHaveBeenCalledWith(p.rows[1], false);
  fireEvent.click(screen.getByRole("button", { name: "Move Review to Later" }));
  expect(p.onPark).toHaveBeenCalledWith(p.rows[1]);
  fireEvent.click(screen.getByRole("button", { name: /^Later/ }));
  expect(p.onLaterToggle).toHaveBeenCalledOnce();
});

it("leads with session titles for main and shared checkouts, and the branch for solo worktrees", () => {
  const p = props();
  const review = { ...p.rows[1]!, sharedWorktree: true };
  render(<MantineProvider><InboxPage {...p} rows={[p.rows[0]!, review, {
    ...review, key: "implement", title: "Implement",
  }, {
    ...review, key: "solo", title: "Solo", primaryLabel: "feature/solo", worktreeLabel: "feature/solo", sharedWorktree: false,
  }]} /></MantineProvider>);

  for (const [title, primary, context] of [
    ["Decision", "Decision", "Pi"],
    ["Review", "Review", "Pi / feature"],
    ["Implement", "Implement", "Pi / feature"],
    ["Solo", "feature/solo", "Pi"],
  ] as const) {
    const row = within(screen.getByRole("button", { name: `Open ${title}` }));
    expect(row.getByText(primary).tagName).toBe("STRONG");
    expect(row.getByText(context).tagName).toBe("SPAN");
  }
});

it("restores parked conversations explicitly and retains archive access", () => {
  const p = props();
  render(<MantineProvider><InboxPage {...p} laterOpen /></MantineProvider>);

  fireEvent.click(screen.getByRole("button", { name: "Resume Parked" }));
  expect(p.onOpen).toHaveBeenCalledWith(p.later[0], true);
  fireEvent.click(screen.getByRole("button", { name: "Archive Parked" }));
  expect(p.onArchive).toHaveBeenCalledWith(p.later[0]);
});

it("shows no caught-up message or duplicate start actions when nothing is waiting", () => {
  const p = props();
  render(<MantineProvider><InboxPage {...p} rows={p.rows.filter(row => row.status === "running")} later={[]} /></MantineProvider>);

  expect(screen.queryByText("Nothing waiting here. Start a session above.")).toBeNull();
  expect(screen.getByRole("button", { name: /^Working/ }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: /Later/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "New session" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Start a session" })).toBeNull();
});
