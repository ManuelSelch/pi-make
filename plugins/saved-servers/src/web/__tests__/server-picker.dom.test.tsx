// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { savedServersUI } from "../index.js";
import { loadServers, saveServers } from "../lib/servers-store.js";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const Provider = savedServersUI.Provider!;
const Overlay = savedServersUI.Overlay!;
const useAction = savedServersUI.commands![0]!.useAction;
function Launcher() {
  const action = useAction();
  return <button disabled={action.disabled} onClick={action.run}>Switch server…</button>;
}

const origin = "https://linux.example";
const homeEndpoint = "ws://localhost:3000/ws";
function start(endpoint = homeEndpoint, configured = true) {
  const select = vi.fn(async () => true);
  const host: PluginUIHost = {
    serverEndpoint: endpoint, connected: false, sessions: [], activeSessionId: null,
    workspaceConnection: configured ? { homeEndpoint, homeLabel: "This Mac", select } : undefined,
    request: vi.fn(), createSession: vi.fn(), focusSession: vi.fn(), focusComposer: vi.fn(), openQuickSwitcher: vi.fn(),
    useOverlayFocus: () => ({ returnFocus: false, onExitTransitionEnd() {} }),
  };
  render(<MantineProvider env="test"><Provider host={host}><Launcher /><Overlay /></Provider></MantineProvider>);
  return select;
}

it("delegates the switch to the shell even when disconnected", async () => {
  saveServers([{ name: "Linux Box", origin }]);
  const select = start();
  fireEvent.click(screen.getByRole("button", { name: "Switch server…" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Switch server" }));
  expect(dialog.getByRole("button", { name: "This Mac" }).getAttribute("aria-current")).toBe("true");
  expect(dialog.queryByRole("button", { name: "Rename This Mac" })).toBeNull();
  expect(dialog.queryByRole("button", { name: "Delete This Mac" })).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "Linux Box" }));
  expect(select).toHaveBeenCalledWith("wss://linux.example/ws");
});

it("moves focus through server choices and Add server without switching connections", async () => {
  saveServers([{ name: "Linux Box", origin }, { name: "Build Box", origin: "https://build.example" }]);
  const select = start("wss://linux.example/ws");
  fireEvent.click(screen.getByRole("button", { name: "Switch server…" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Switch server" }));
  const home = dialog.getByRole("button", { name: "Back to This Mac" });
  const linux = dialog.getByRole("button", { name: "Linux Box" });
  const build = dialog.getByRole("button", { name: "Build Box" });
  const add = dialog.getByRole("button", { name: "Add server…" });
  expect(document.activeElement).toBe(linux);

  function move(key: "ArrowUp" | "ArrowDown", to: HTMLElement) {
    fireEvent.keyDown(document.activeElement!, { key });
    expect(document.activeElement).toBe(to);
  }
  move("ArrowDown", build);
  move("ArrowDown", add);
  move("ArrowDown", home);
  move("ArrowUp", add);
  move("ArrowUp", build);
  move("ArrowUp", linux);
  expect(linux.getAttribute("aria-current")).toBe("true");
  expect(select).not.toHaveBeenCalled();
});

it("restores a starting point for arrow navigation when returning from Add server", async () => {
  saveServers([{ name: "Linux Box", origin }]);
  start();
  fireEvent.click(screen.getByRole("button", { name: "Switch server…" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add server…" }));
  fireEvent.click(await screen.findByRole("button", { name: "Back" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Switch server" }));
  const home = dialog.getByRole("button", { name: "This Mac" });
  expect(document.activeElement).toBe(home);
  fireEvent.keyDown(home, { key: "ArrowDown" });
  expect(document.activeElement).toBe(dialog.getByRole("button", { name: "Linux Box" }));
});

it("adds a profile and delegates connecting without writing an active selection", async () => {
  const select = start();
  fireEvent.click(screen.getByRole("button", { name: "Switch server…" }));
  fireEvent.click(await screen.findByRole("button", { name: "Add server…" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Add server" }));
  fireEvent.change(dialog.getByRole("textbox", { name: "Name" }), { target: { value: "Linux Box" } });
  fireEvent.change(dialog.getByRole("textbox", { name: "Pi Chat URL" }), { target: { value: origin } });
  fireEvent.click(dialog.getByRole("button", { name: "Connect" }));
  expect(select).toHaveBeenCalledWith("wss://linux.example/ws");
  expect(loadServers("http:")).toEqual([{ name: "Linux Box", origin }]);
});

it("offers a return to the original workspace inside the picker when switched", async () => {
  saveServers([{ name: "Linux Box", origin }]);
  const select = start("wss://linux.example/ws");
  fireEvent.click(screen.getByRole("button", { name: "Switch server…" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Switch server" }));
  expect(dialog.getByRole("button", { name: "Linux Box" }).getAttribute("aria-current")).toBe("true");
  fireEvent.click(dialog.getByRole("button", { name: "Back to This Mac" }));
  expect(select).toHaveBeenCalledWith(null);
});

it("renames the active profile in place without reconnecting and keeps its origin", async () => {
  saveServers([{ name: "Linux Box", origin }]);
  const select = start("wss://linux.example/ws");
  fireEvent.click(screen.getByRole("button", { name: "Switch server…" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Switch server" }));

  fireEvent.click(dialog.getByRole("button", { name: "Rename Linux Box" }));
  const input = dialog.getByRole("textbox", { name: "Server name" });
  expect(document.activeElement).toBe(input);
  expect(fireEvent.keyDown(input, { key: "ArrowDown" })).toBe(true);
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "   " } });
  expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Save name" }).disabled).toBe(true);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(document.activeElement).toBe(dialog.getByRole("button", { name: "Rename Linux Box" }));
  expect(loadServers("http:")).toEqual([{ name: "Linux Box", origin }]);

  fireEvent.click(dialog.getByRole("button", { name: "Rename Linux Box" }));
  fireEvent.change(dialog.getByRole("textbox", { name: "Server name" }), { target: { value: " Studio " } });
  fireEvent.click(dialog.getByRole("button", { name: "Save name" }));
  const renamed = dialog.getByRole("button", { name: "Studio" });
  expect(renamed.getAttribute("aria-current")).toBe("true");
  expect(loadServers("http:")).toEqual([{ name: "Studio", origin }]);
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(renamed);
  expect(select).toHaveBeenCalledWith("wss://linux.example/ws");
});

it("confirms deletion inline and removes only the saved entry, even when active", async () => {
  const other = { name: "Build Box", origin: "https://build.example" };
  saveServers([{ name: "Linux Box", origin }, other]);
  const select = start("wss://linux.example/ws");
  fireEvent.click(screen.getByRole("button", { name: "Switch server…" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Switch server" }));

  fireEvent.click(dialog.getByRole("button", { name: "Delete Linux Box" }));
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(dialog.getByText("Delete Linux Box?")).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Rename Build Box" }));
  expect(document.activeElement).toBe(dialog.getByRole("textbox", { name: "Server name" }));
  expect(dialog.queryByText("Delete Linux Box?")).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(loadServers("http:")).toEqual([{ name: "Linux Box", origin }, other]);
  fireEvent.click(dialog.getByRole("button", { name: "Delete Linux Box" }));
  fireEvent.click(dialog.getByRole("button", { name: "Confirm delete Linux Box" }));

  expect(dialog.queryByRole("button", { name: "Linux Box" })).toBeNull();
  expect(document.activeElement).toBe(dialog.getByRole("button", { name: "Add server…" }));
  expect(loadServers("http:")).toEqual([other]);
  expect(select).not.toHaveBeenCalled();
  expect(dialog.getByRole("button", { name: "Build Box" })).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Back to This Mac" }));
  expect(select).toHaveBeenCalledWith(null);
});

it("keeps the profile when storage rejects an edit", async () => {
  saveServers([{ name: "Linux Box", origin }]);
  start();
  fireEvent.click(screen.getByRole("button", { name: "Switch server…" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Switch server" }));
  const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Unavailable"); });
  try {
    fireEvent.click(dialog.getByRole("button", { name: "Delete Linux Box" }));
    fireEvent.click(dialog.getByRole("button", { name: "Confirm delete Linux Box" }));
    expect(dialog.getByRole("alert").textContent).toContain("Could not save servers");
    fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(dialog.getByRole("button", { name: "Linux Box" })).toBeTruthy();
    expect(loadServers("http:")).toEqual([{ name: "Linux Box", origin }]);
  } finally { setItem.mockRestore(); }
});

it("does not offer switching when the embedding shell lacks the connection capability", () => {
  start(homeEndpoint, false);
  expect((screen.getByRole("button", { name: "Switch server…" }) as HTMLButtonElement).disabled).toBe(true);
});
