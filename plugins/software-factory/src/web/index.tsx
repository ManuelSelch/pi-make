import { Text } from "@mantine/core";
import { IconRobot } from "@tabler/icons-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { definePlugin, type PluginUI, type PluginUIHost, type PluginUIProviderProps } from "@manuelselch/pi-sdk/plugins";
import { factoryContract, type Board } from "../contract.js";
import { FactoryBoard } from "./Board.js";
import { Approval } from "./Approval.js";
import { FactorySettings } from "./Settings.js";
import { boardStyles } from "./styles.js";

const Host = createContext<PluginUIHost | null>(null);
function Provider({ host, children }: PluginUIProviderProps<ReactNode>) {
  return <Host.Provider value={host}>{children}</Host.Provider>;
}
function FactoryPanel() {
  const host = useContext(Host);
  return host && <ConnectedPanel host={host}/>;
}
function Settings({ onClose }: { onClose(): void }) {
  const host = useContext(Host);
  return host?.activeSessionId && host.connected ? <FactorySettings key={host.activeSessionId} host={host} sessionId={host.activeSessionId} close={onClose}/> :
    <Text size="sm" c="dimmed">Open a session in the mapped repository on your Home server first.</Text>;
}
function ConnectedPanel({ host }: { host: PluginUIHost }) {
  const [review, setReview] = useState<{ id: string; sessionId: string }>();
  const [refreshKey, refreshBoard] = useState(0);
  const refresh = useCallback(() => refreshBoard(key => key + 1), []);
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
  }, [sessionId, request, connected, refreshKey]);
  const board = snapshot?.sessionId === sessionId ? snapshot?.board : undefined;
  if (!connected || !board) return <Text role="status" p="md" size="sm" c="dimmed">{connected ? "Loading factory…" : "Factory server disconnected."}</Text>;
  return <><style>{boardStyles}</style><FactoryBoard board={board} retryChecks={async id => {
    if (!sessionId) return false;
    try { return await request(client => client.plugin(factoryContract)["retry-checks"]({ sessionId, id })); }
    finally { refresh(); }
  }} openReview={id => { if (sessionId) setReview({ id, sessionId }); }} openSession={run => {
    if (run.sessionId && host.sessions.some(session => session.sessionId === run.sessionId)) { host.focusSession(run.sessionId); host.focusComposer(); }
    else if (run.sessionPath) host.openSavedSession?.(run.sessionPath);
  }}/>
  {review && review.sessionId === sessionId && <Approval key={`${review.sessionId}/${review.id}`} host={host}
    sessionId={review.sessionId} id={review.id} close={() => setReview(undefined)} refresh={refresh}/>}</>;
}

const web = {
  Provider,
  Settings,
  contributions: [{ id: "software-factory.board", label: "Factory", placement: "side-panel", Icon: () => <IconRobot size={16}/>,
    available: context => context.view === "transcript", Component: FactoryPanel }],
} satisfies PluginUI<ReactNode>;
export const factoryPlugin = definePlugin({ id: "software-factory", provides: [factoryContract], web: () => web });
export { factoryContract };
