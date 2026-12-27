import { Modal } from "@mantine/core";
import { definePlugin, type PluginUI, type PluginUIProviderProps } from "@manuelselch/pi-sdk/plugins";
import { createContext, useContext, useState, type ReactNode } from "react";
import { AddServerForm, ServerPicker, type ServerEdit } from "./components/ServerPicker.js";
import { addServer, endpointOrigin, loadServers, renameServer, saveServers, serverEndpoint, type SavedServer } from "./lib/servers-store.js";

type Panel = "picker" | "add" | null;
const SavedServersContext = createContext<ReturnType<typeof useSavedServers> | undefined>(undefined);

function useSavedServers(host: PluginUIProviderProps<ReactNode>["host"]) {
  const connection = host.workspaceConnection;
  const [profiles, setProfiles] = useState(() => loadServers(window.location.protocol));
  const [panel, setPanel] = useState<Panel>(null);
  const [edit, setEdit] = useState<ServerEdit | null>(null);
  const [error, setError] = useState<string>();
  const open = panel !== null && !!connection;
  const focus = host.useOverlayFocus(open);

  function changeEdit(next: ServerEdit | null) { setError(undefined); setEdit(next); }
  function show(next: Panel) { changeEdit(null); setPanel(next); }
  function persist(next: SavedServer[]): string | undefined {
    const failure = saveServers(next);
    if (failure) return failure;
    setProfiles(next);
  }
  function select(origin: string | null) {
    if (!connection) return;
    show(null);
    void connection.select(origin ? serverEndpoint(origin) : null).catch((failure: unknown) => {
      setError(failure instanceof Error ? failure.message : "Could not switch servers.");
      setPanel("picker");
    });
  }
  function add(name: string, address: string): string | undefined {
    if (!connection) return;
    const profile = addServer(profiles, name, address, window.location.protocol);
    if (typeof profile === "string") return profile;
    if (profile.origin === endpointOrigin(connection.homeEndpoint)) return "This is the original workspace server.";
    const failure = persist([...profiles, profile]);
    if (failure) return failure;
    select(profile.origin);
  }
  function applyEdit(next: SavedServer[] | string): boolean {
    const failure = typeof next === "string" ? next : persist(next);
    if (failure) { setError(failure); return false; }
    changeEdit(null);
    return true;
  }
  function rename(origin: string, name: string) { applyEdit(renameServer(profiles, origin, name)); }
  function remove(origin: string) { return applyEdit(profiles.filter(profile => profile.origin !== origin)); }

  return { connection, profiles, activeEndpoint: host.serverEndpoint, panel, open, focus, error, edit, changeEdit, show, select, add, rename, remove };
}

function SavedServersProvider({ host, children }: PluginUIProviderProps<ReactNode>) {
  const state = useSavedServers(host);
  return <SavedServersContext.Provider value={state}>{children}</SavedServersContext.Provider>;
}

function usePicker() { return useContext(SavedServersContext)!; }

function SavedServersOverlay() {
  const state = usePicker();
  if (!state.connection) return null;
  const adding = state.panel === "add";
  return <Modal {...state.focus} opened={state.open} onClose={() => state.show(null)} title={adding ? "Add server" : "Switch server"} centered
    closeOnEscape={!state.edit} onKeyDown={event => {
      if (state.edit && event.key === "Escape" && !event.nativeEvent.isComposing) state.changeEdit(null);
    }}>
    {adding ? <AddServerForm onAdd={state.add} onBack={() => state.show("picker")} error={state.error} /> :
      <ServerPicker profiles={state.profiles} homeLabel={state.connection.homeLabel} onSelect={state.select} onAdd={() => state.show("add")} error={state.error}
        edit={state.edit} onEdit={state.changeEdit} onRename={state.rename} onRemove={state.remove}
        home={state.activeEndpoint === state.connection.homeEndpoint} active={state.activeEndpoint && endpointOrigin(state.activeEndpoint)} />}
  </Modal>;
}

export const savedServersUI: PluginUI<ReactNode> = {
  Provider: SavedServersProvider,
  commands: [{
    id: "saved-servers.switch",
    name: "Switch server…",
    description: "Choose a saved Pi server",
    placements: ["menus"],
    useAction() {
      const state = usePicker();
      return { run: () => { if (state.connection) state.show("picker"); }, disabled: !state.connection, keywords: ["remote", "host", "connection"] };
    },
  }],
  Overlay: SavedServersOverlay,
  useOverlayOpen: () => usePicker().open,
};

export const savedServersPlugin = definePlugin({ id: "saved-servers", web: () => savedServersUI });
