// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { PiClient } from "@manuelselch/pi-sdk";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import type { CloneResult } from "../../../repository-clone.js";
import { CloneRepositoryDialog } from "../CloneRepositoryDialog.js";

const url = "https://github.com/acme/field-notes.git";
const path = "/srv/repos/field-notes";
afterEach(cleanup);

function show() {
  const root = vi.fn(async () => ({ path: "/srv/repos", separator: "/" }));
  const start = vi.fn<() => Promise<CloneResult>>().mockResolvedValue({ status: "cloning" });
  const status = vi.fn<() => Promise<CloneResult>>().mockResolvedValue({ status: "ready", path });
  const createSession = vi.fn<PluginUIHost["createSession"]>().mockResolvedValue("session");
  const close = vi.fn();
  const client = { plugin: () => ({ root, start, status }) } as unknown as PiClient;
  const host: PluginUIHost = {
    serverEndpoint: "wss://pi.homelab.local/ws", connected: true, activeSessionId: null, sessions: [],
    request: invoke => invoke(client), createSession, focusSession: vi.fn(), focusComposer: vi.fn(), openQuickSwitcher: vi.fn(),
    useOverlayFocus: () => ({ returnFocus: false, onExitTransitionEnd: vi.fn() }),
  };
  render(<MantineProvider><CloneRepositoryDialog opened host={host} close={close} {...host.useOverlayFocus(true)} /></MantineProvider>);
  return { start, status, createSession, close };
}

async function submit() {
  await screen.findByText("/srv/repos");
  fireEvent.change(screen.getByRole("textbox", { name: "Git URL" }), { target: { value: url } });
  expect(screen.getByText(path)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clone and open" }));
}

test("shows the remote destination and opens a session only after cloning finishes", async () => {
  const { start, status, createSession, close } = show();
  expect(screen.getByText("pi.homelab.local")).toBeTruthy();
  await submit();
  expect(screen.getByText("Cloning repository…")).toBeTruthy();
  expect(createSession).not.toHaveBeenCalled();
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(start).toHaveBeenCalledExactlyOnceWith({ id: expect.stringMatching(/^[0-9a-f]{32}$/), url }, { signal: expect.any(AbortSignal) });
  expect(status).toHaveBeenCalledOnce();
  expect(createSession).toHaveBeenCalledExactlyOnceWith(path, expect.any(AbortSignal));
});

test("a session failure keeps the checkout and retry only opens the same checkout", async () => {
  const { start, createSession, close } = show();
  start.mockResolvedValue({ status: "ready", path });
  createSession.mockRejectedValueOnce(new Error("not available"));
  await submit();
  expect((await screen.findByRole("alert")).textContent).toContain("Repository cloned, but the session didn’t open");
  fireEvent.click(screen.getByRole("button", { name: "Retry opening" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(start).toHaveBeenCalledOnce();
  expect(createSession.mock.calls.map(([destination]) => destination)).toEqual([path, path]);
});

test("a known clone failure allows retry but never opens a missing checkout", async () => {
  const { start, createSession } = show();
  start.mockResolvedValueOnce({ status: "failed", code: "cloneFailed", message: "Check Git access." })
    .mockResolvedValueOnce({ status: "ready", path });
  await submit();
  await screen.findByText("Check Git access.");
  expect(createSession).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry clone" }));
  await waitFor(() => expect(createSession).toHaveBeenCalledExactlyOnceWith(path, expect.any(AbortSignal)));
  expect(start).toHaveBeenCalledTimes(2);
  expect(start.mock.calls[0]).not.toEqual(start.mock.calls[1]);
});
