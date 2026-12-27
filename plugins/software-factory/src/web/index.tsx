import { Text } from "@mantine/core";
import { IconRobot } from "@tabler/icons-react";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { definePlugin, type PluginUI, type PluginUIHost, type PluginUIProviderProps } from "@manuelselch/pi-sdk/plugins";
import { factoryContract, type Board, type HomeBoard, type RunScope } from "../contract.js";
import { FactoryBoard } from "./Board.js";
import { FactoryHomeOverview, FactoryHomeSection } from "./HomeOverview.js";
import { Approval } from "./Approval.js";
import { FactorySettings } from "./Settings.js";
import { boardStyles } from "./styles.js";
import type { RunAction, SessionLink } from "./RunActions.js";

const Host = createContext<PluginUIHost | null>(null);
function Provider({ host, children }: PluginUIProviderProps<ReactNode>) {
  return <Host.Provider value={host}>{children}</Host.Provider>;
}
function FactoryPanel() {
  const host = useContext(Host);
  return host && <ConnectedPanel host={host}/>;
}
function FactoryHome() {
  const host = useContext(Host);
  return host && <ConnectedHome host={host}/>;
}
function openRunSession(host: PluginUIHost, run: SessionLink) {
  if (run.sessionId && host.sessions.some(session => session.sessionId === run.sessionId)) { host.focusSession(run.sessionId); host.focusComposer(); }
  else if (run.sessionPath) host.openSavedSession?.(run.sessionPath);
}
async function submitRunAction(request: PluginUIHost["request"], refresh: () => void, scope: RunScope, action: RunAction, id: string) {
  try { return await request(client => client.plugin(factoryContract)[action]({ ...scope, id })); }
  finally { refresh(); }
}
function ConnectedHome({ host }: { host: PluginUIHost }) {
  const [snapshot, setSnapshot] = useState<HomeBoard>();
  const [review, setReview] = useState<{ id: string; repository: string; repositoryId: string }>();
  const [refreshKey, refreshBoard] = useState(0);
  const refresh = useCallback(() => refreshBoard(key => key + 1), []);
  const { request, connected } = host;
  useEffect(() => {
    if (!connected) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const value = await request(client => client.plugin(factoryContract)["home-board"]({}));
        if (!stale) setSnapshot(value);
      } catch {
        if (!stale) setSnapshot({ status: "unavailable", repositories: [] });
      } finally { if (!stale) timer = setTimeout(() => { void poll(); }, 2_500); }
    }
    void poll();
    return () => { stale = true; clearTimeout(timer); };
  }, [connected, request, refreshKey]);
  if (!connected || !snapshot) return <FactoryHomeSection><Text role="status" size="sm" c="dimmed">{connected ? "Loading factory…" : "Factory server disconnected."}</Text></FactoryHomeSection>;
  return <>
    <FactoryHomeOverview snapshot={snapshot} reloadQueue={async repositoryId => {
      try { return await request(client => client.plugin(factoryContract)["reload-queue"]({ repositoryId })); }
      finally { refresh(); }
    }} runAction={(repo, action, id) => submitRunAction(request, refresh, { repositoryId: repo.repositoryId }, action, id)} openSession={run => openRunSession(host, run)} openReview={(repo, run) => setReview({ id: run.id, repositoryId: repo.repositoryId, repository: repo.repository })} retryChecks={async (repo, run) => {
      try { return await request(client => client.plugin(factoryContract)["retry-checks"]({ repositoryId: repo.repositoryId, id: run.id })); }
      finally { refresh(); }
    }}/>
    {review && <Approval key={`${review.repositoryId}/${review.id}`} host={host} scope={{ repositoryId: review.repositoryId }} repository={review.repository}
      id={review.id} close={() => setReview(undefined)} refresh={refresh}/>}
  </>;
}
function Settings() {
  const host = useContext(Host);
  return host?.connected ? <FactorySettings host={host}/> : <Text size="sm" c="dimmed">Factory server disconnected.</Text>;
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
  return <><style>{boardStyles}</style><FactoryBoard board={board} runAction={sessionId ? (action, id) => submitRunAction(request, refresh, { sessionId }, action, id) : undefined} retryChecks={async id => {
    if (!sessionId) return false;
    try { return await request(client => client.plugin(factoryContract)["retry-checks"]({ sessionId, id })); }
    finally { refresh(); }
  }} openReview={id => { if (sessionId) setReview({ id, sessionId }); }} openSession={run => openRunSession(host, run)}/>
  {review && review.sessionId === sessionId && <Approval key={`${review.sessionId}/${review.id}`} host={host}
    scope={{ sessionId: review.sessionId }} id={review.id} close={() => setReview(undefined)} refresh={refresh}/>}</>;
}

const web = {
  Provider,
  Settings,
  contributions: [{ id: "software-factory.board", label: "Factory", placement: "side-panel", Icon: () => <IconRobot size={16}/>,
    available: context => context.view === "transcript", Component: FactoryPanel },
    { id: "software-factory.home", placement: "home.section", Component: FactoryHome }],
} satisfies PluginUI<ReactNode>;
export const factoryPlugin = definePlugin({ id: "software-factory", provides: [factoryContract], web: () => web });
export { factoryContract };
