// @vitest-environment jsdom
import { pluginFixtureRequest } from "../../../../../../testing/infra/ui/plugin-client-fixture.js";
import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RegisteredPlugins } from "../../../../app/plugins/RegisteredPlugins.js";
import { PluginOverlayOutlet } from "../../../../app/plugins/PluginProvider.js";
import { OverlayController, useOverlays } from "../../../../app/overlays/OverlayController.js";
import type { ProjectCatalogue, Tab } from "../../../../types/view-types.js";
import { SessionActionsProvider } from "../../actions/stores/SessionActionsProvider.js";
import { ConfirmDialogProvider } from "../../../../components/confirm/ConfirmDialogProvider.js";
import { initialChatState } from "../../../../app/stores/chat-state.js";
import { QuickOpenContainer } from "../components/QuickOpenContainer.js";

const controller = vi.hoisted(() => ({
  serverEndpoint: { endpoint: "ws://test/ws" }, request: undefined as unknown as typeof pluginFixtureRequest,
  createAndFocusSession: vi.fn(),
  app: { activeSessionId: "active", tabs: [] as Tab[], tabsKnown: true, openingTabs: 0, closingSessionIds: [] as string[], connection: "open", appFeatures: [], catalogue: { projects: [] } as ProjectCatalogue },
  state: {} as typeof initialChatState, newSession: vi.fn(), openSession: vi.fn(), openProject: vi.fn(), focusTab: vi.fn(),
  inbox: { later: [] as { path: string }[] },
}));
vi.mock("../../../../app/AppControllerContext.js", () => ({ useAppController: () => controller }));
beforeEach(() => {
  controller.request = pluginFixtureRequest;
  controller.app.tabs = [];
  controller.app.activeSessionId = "";
  controller.inbox.later = [];
  controller.state = { ...initialChatState, projectPath: "/current" };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); window.history.replaceState(null, "", "/"); });
it("opens via Cmd+O from a session and Escape closes without changing sessions", async () => {
  {
    controller.app.activeSessionId = "one";
    controller.app.tabs = [{ sessionId: "one", title: "One", projectPath: "/current", projectName: "current", status: "idle" }];
  }
  render(<MantineProvider><OverlayController><Harness /></OverlayController></MantineProvider>);
  const event = new KeyboardEvent("keydown", { key: "o", code: "KeyO", metaKey: true, bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  const input = await screen.findByRole("textbox");
  expect(screen.getByRole("status").textContent).toContain('"quickOpen":true');
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.getByRole("status").textContent).toContain('"quickOpen":false');
  expect(controller.newSession).not.toHaveBeenCalled();
  expect(controller.openSession).not.toHaveBeenCalled();
});

function Harness() {
  return <ConfirmDialogProvider><RegisteredPlugins><HarnessContent /></RegisteredPlugins></ConfirmDialogProvider>;
}
function HarnessContent() {
  const overlays = useOverlays();
  return <><button onClick={() => overlays.open("quickOpen")}>Open palette</button><SessionActionsProvider><QuickOpenContainer /></SessionActionsProvider>
    <PluginOverlayOutlet /><output>{JSON.stringify(overlays.state)}</output></>;
}
it.each([
  ["Settings", '"settings":true'], ["Open folder…", "folder"],
] as const)("opens the existing overlay for %s and closes the palette", async (title, state) => {
  render(<MantineProvider><OverlayController><Harness /></OverlayController></MantineProvider>);
  fireEvent.click(screen.getByText("Open palette"));
  fireEvent.click(await screen.findByRole("button", { name: "/ Actions" }));
  await act(async () => { await vi.dynamicImportSettled(); });
  fireEvent.click(screen.getByRole("option", { name: new RegExp(`Action: ${title}`) }));
  if (state === "folder") expect(await screen.findByRole("dialog", { name: "Open server folder" })).toBeTruthy();
  else expect(screen.getByRole("status").textContent).toContain(state);
  expect(screen.getByRole("status").textContent).toContain('"quickOpen":false');
});
it("opens matching sessions and creates a new session from the project row", async () => {
  controller.app.catalogue = { projects: [{
    path: "/project", displayPath: "~/project", name: "project", exists: true, modified: 10, sessionCount: 1,
    sessions: [{ path: "/sessions/latest.jsonl", id: "latest", title: "Latest", nameSource: "manual", modified: 10, created: 1, messageCount: 2 }],
  }] };
  render(<MantineProvider><OverlayController><Harness /></OverlayController></MantineProvider>);
  fireEvent.click(screen.getByText("Open palette"));
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "project" } });
  fireEvent.click(screen.getByRole("option", { name: /Session: Latest/ }));
  expect(controller.openSession).toHaveBeenCalledWith("/sessions/latest.jsonl");

  cleanup();
  controller.app.catalogue = { projects: [{
    path: "/project", displayPath: "~/project", name: "project", exists: true, modified: 10, sessionCount: 1, sessions: [],
  }] };
  render(<MantineProvider><OverlayController><Harness /></OverlayController></MantineProvider>);
  fireEvent.click(screen.getByText("Open palette"));
  fireEvent.change(await screen.findByRole("textbox"), { target: { value: "#project" } });
  fireEvent.click(screen.getByRole("option", { name: /Folder action: project.*New session/ }));
  expect(controller.newSession).toHaveBeenCalledWith("/project");
});
it("hides only the chosen folder by its exact path, without closing Quick Open", async () => {
  const projects = ["/first/new-checkout", "/second/new-checkout"].map(path => ({
    path, displayPath: path, name: "new-checkout", exists: false, modified: 10, sessionCount: 0, sessions: [],
  }));
  controller.app.catalogue = { projects };
  const removeProject = vi.fn(async (_path: string) => {});
  controller.request = invoke => pluginFixtureRequest(client => invoke(Object.assign(client, { removeProject })));
  const view = <MantineProvider><OverlayController><Harness /></OverlayController></MantineProvider>;
  const { rerender } = render(view);
  fireEvent.click(screen.getByText("Open palette"));
  const input = await screen.findByRole("textbox");
  fireEvent.change(input, { target: { value: "#new-checkout" } });
  expect(screen.getAllByRole("option", { name: /Folder action: new-checkout/ })).toHaveLength(2);
  expect(screen.queryByText(projects[1]!.path)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: `Folder actions for ${projects[1]!.path}` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Hide folder" }));
  expect(removeProject).toHaveBeenCalledExactlyOnceWith(projects[1]!.path);
  expect(controller.newSession).not.toHaveBeenCalled();
  expect(controller.app.catalogue.projects).toHaveLength(2);
  controller.app.catalogue = { projects: [projects[0]!] };
  rerender(<MantineProvider><OverlayController><Harness /></OverlayController></MantineProvider>);
  expect(screen.getAllByRole("option", { name: /Folder action: new-checkout/ })).toHaveLength(1);
  expect(await screen.findByText("Hidden: new-checkout")).toBeTruthy();
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(document.activeElement).toBe(input);
});

it("opens folder actions from the keyboard and leaves the folder visible if hiding fails", async () => {
  const path = "/project";
  controller.app.catalogue = { projects: [{
    path, displayPath: path, name: "project", exists: true, modified: 10, sessionCount: 0, sessions: [],
  }] };
  const removeProject = vi.fn(async () => { throw new Error("Permission denied"); });
  controller.request = invoke => pluginFixtureRequest(client => invoke(Object.assign(client, { removeProject })));
  render(<MantineProvider><OverlayController><Harness /></OverlayController></MantineProvider>);
  fireEvent.click(screen.getByText("Open palette"));
  const input = await screen.findByRole("textbox");
  fireEvent.change(input, { target: { value: "#project" } });
  fireEvent.keyDown(input, { key: "F10", shiftKey: true });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Hide folder" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Could not hide folder: Permission denied");
  expect(screen.getByRole("option", { name: /Folder action: project/ })).toBeTruthy();
});

it("starts a new session in the current project through the application controller", async () => {
  controller.app.activeSessionId = "one";
  controller.app.tabs = [{ sessionId: "one", title: "One", projectPath: "/current", projectName: "current", status: "idle" }];
  render(<MantineProvider><OverlayController><Harness /></OverlayController></MantineProvider>);
  fireEvent.click(screen.getByText("Open palette"));
  fireEvent.click(await screen.findByRole("button", { name: "/ Actions" }));
  fireEvent.click(screen.getByRole("option", { name: /Action: New session/ }));
  expect(controller.newSession).toHaveBeenCalledWith("/current");
});
