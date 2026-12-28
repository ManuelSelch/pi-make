// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PluginUIHost, RemoteContractClient } from "@manuelselch/pi-sdk/plugins";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type factoryContract, type RepositorySettings } from "../../contract.js";
import { FactorySettings } from "../Settings.js";

const scrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  vi.stubGlobal("matchMedia", (media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (scrollIntoView) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scrollIntoView);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
});

test("lists, adds and removes repositories from settings without a session or confirmation", async () => {
  let snapshot: RepositorySettings = {
    status: "ready", mappingsAvailable: true, mapped: [{ repositoryId: "beta", label: "beta" }],
    configured: [{ repositoryId: "alpha", repository: "example/alpha", branch: "main", project: "Alpha", account: "Pi", state: "busy" }],
  };
  const rpc = {
    "repository-settings": () => Promise.resolve(snapshot),
    settings: vi.fn().mockResolvedValue({ kind: "ready", repository: "example/beta", project: "Beta", branch: "main", accounts: [{ id: "pi", name: "Pi" }] }),
    configure: vi.fn<RemoteContractClient<typeof factoryContract>["configure"]>(() => {
      snapshot = { ...snapshot, mapped: [], configured: [...snapshot.configured, { repositoryId: "beta", repository: "example/beta", branch: "main", project: "Beta", account: "Pi", state: "idle" }] };
      return Promise.resolve({ kind: "ready", accounts: [] });
    }),
    "remove-repository": vi.fn(({ repositoryId }: { repositoryId: string }) => {
      snapshot = { ...snapshot, configured: snapshot.configured.filter(repo => repo.repositoryId !== repositoryId) };
      return Promise.resolve("removed" as const);
    }),
  } satisfies Partial<RemoteContractClient<typeof factoryContract>>;
  const host = { request: (run: (client: unknown) => unknown) => run({ plugin: () => rpc }), connected: true } as unknown as PluginUIHost;
  render(<MantineProvider env="test"><FactorySettings host={host}/></MantineProvider>);

  const blocked = await screen.findByRole("button", { name: "Remove example/alpha from Factory" }) as HTMLButtonElement;
  expect(blocked.disabled).toBe(true);
  async function chooseBeta() {
    fireEvent.click(await screen.findByRole("button", { name: "Add repository" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Mapped repository" }));
    fireEvent.click(screen.getByRole("option", { name: "beta" }));
  }
  rpc.settings.mockResolvedValueOnce({ kind: "missing-workflow", branch: "main", accounts: [] });
  await chooseBeta();
  expect((await screen.findByRole("alert")).textContent).toContain("No GitHub Actions push workflow found on “main”.");
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await chooseBeta();
  fireEvent.click(await screen.findByRole("combobox", { name: "Kaneo account" }));
  fireEvent.click(screen.getByRole("option", { name: "Pi" }));
  rpc.configure.mockResolvedValueOnce({ kind: "pipeline-unavailable", accounts: [] });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findByRole("alert")).textContent).toContain("could not find the Pi pipeline extension on Home");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  expect(rpc.settings).toHaveBeenCalledWith({ repositoryId: "beta" });
  expect(rpc.configure).toHaveBeenCalledWith({ repositoryId: "beta", account: "pi" });
  fireEvent.click(await screen.findByRole("button", { name: "Remove example/beta from Factory" }));
  expect(rpc["remove-repository"]).toHaveBeenCalledWith({ repositoryId: "beta" });
  expect((await screen.findByRole("status")).textContent).toBe("example/beta removed from Factory.");
  expect(screen.queryByRole("button", { name: "Remove example/beta from Factory" })).toBeNull();
  expect(screen.getByText("example/alpha")).toBeDefined();
});
