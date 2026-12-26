import { Text } from "@mantine/core";
import { IconTimelineEvent } from "@tabler/icons-react";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { definePlugin, type PluginUI, type PluginUIHost, type PluginUIProviderProps } from "@manuelselch/pi-sdk/plugins";
import { factoryContract, type Board } from "../contract.js";
import { FactoryBoard } from "./Board.js";
import { boardStyles } from "./styles.js";

const Host = createContext<PluginUIHost | null>(null);
function Provider({ host, children }: PluginUIProviderProps<ReactNode>) {
  return <Host.Provider value={host}>{children}</Host.Provider>;
}
function FactoryPanel() {
  const host = useContext(Host);
  return host && <ConnectedPanel host={host}/>;
}
function ConnectedPanel({ host }: { host: PluginUIHost }) {
  const [snapshot, setSnapshot] = useState<{ sessionId: string; board: Board }>();
  const sessionId = host.activeSessionId;
  const { request, connected } = host;
  useEffect(() => {
    if (!sessionId || !connected) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const board = await request(client => client.plugin(factoryContract).board({ sessionId }));
        if (!stale) setSnapshot({ sessionId, board });
      } catch {
        if (!stale) setSnapshot(old => ({ sessionId, board: { branch: "main", active: [], recent: [], queue: [], ...(old?.sessionId === sessionId ? old.board : {}), status: "unavailable" } }));
      } finally { if (!stale) timer = setTimeout(() => { void refresh(); }, 2_500); }
    };
    void refresh();
    return () => { stale = true; clearTimeout(timer); };
  }, [sessionId, request, connected]);
  const board = snapshot?.sessionId === sessionId ? snapshot?.board : undefined;
  if (!connected || !board) return <Text role="status" p="md" size="sm" c="dimmed">{connected ? "Loading factory…" : "Factory server disconnected."}</Text>;
  return <><style>{boardStyles}</style><FactoryBoard board={board} openSession={run => {
    if (run.sessionId && host.sessions.some(session => session.sessionId === run.sessionId)) { host.focusSession(run.sessionId); host.focusComposer(); }
    else if (run.sessionPath) host.openSavedSession?.(run.sessionPath);
  }}/></>;
}

const web = {
  Provider,
  contributions: [{ id: "software-factory.board", label: "Factory", placement: "side-panel", Icon: () => <IconTimelineEvent size={16}/>,
    available: context => context.view === "transcript", Component: FactoryPanel }],
} satisfies PluginUI<ReactNode>;
export const factoryPlugin = definePlugin({ id: "software-factory", provides: [factoryContract], web: () => web });
export { factoryContract };
