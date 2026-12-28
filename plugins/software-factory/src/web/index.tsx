import { Text } from "@mantine/core";
import { IconRobot } from "@tabler/icons-react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import type { PiClient } from "@manuelselch/pi-sdk";
import { definePlugin, type PluginHomeSectionProps, type PluginHomeSessionLink, type PluginUI, type PluginUIHost, type PluginUIProviderProps } from "@manuelselch/pi-sdk/plugins";
import { factoryContract, type HomeBoard, type SessionRun } from "../contract.js";
import { FactoryHomeBoard } from "./HomeBoard.js";
import { FactorySessionRun } from "./SessionRun.js";
import { homeStyles } from "./home-styles.js";
import { FactorySettings } from "./Settings.js";
import type { SessionLink } from "./RunActions.js";

const Host = createContext<PluginUIHost | null>(null);
function Provider({ host, children }: PluginUIProviderProps<ReactNode>) {
  return <Host.Provider value={host}>{children}</Host.Provider>;
}
function FactoryTranscriptEnd() {
  const host = useContext(Host);
  const sessionId = host?.activeSessionId;
  return host?.connected && sessionId ? <ConnectedSession key={sessionId} host={host} sessionId={sessionId}/> : null;
}
function FactoryHome(props: PluginHomeSectionProps) {
  const host = useContext(Host);
  return host?.connected ? <ConnectedHome host={host} {...props}/> : <HomeSection><Text role="status" size="sm" c="dimmed">Factory server disconnected.</Text></HomeSection>;
}
function HomeSection({ children }: { children: ReactNode }) {
  return <section aria-label="Tiny Software Factory">
    <style>{homeStyles}</style>
    <h2 className="sf-home-title"><IconRobot size={17} aria-hidden/> Tiny Software Factory</h2>
    {children}
  </section>;
}
function canOpenRunSession(host: Pick<PluginUIHost, "sessions" | "openSavedSession">, run: SessionLink) {
  return Boolean(run.sessionId && host.sessions.some(session => session.sessionId === run.sessionId) || run.sessionPath && host.openSavedSession);
}
export function claimedFactorySessions(snapshot: HomeBoard | undefined, host: Pick<PluginUIHost, "sessions" | "openSavedSession">): PluginHomeSessionLink[] {
  if (snapshot?.status !== "ready") return [];
  return snapshot.repositories.flatMap(repo => repo.board.status === "ready" ? repo.board.active
    .filter(run => run.phase !== "Done" && canOpenRunSession(host, run)).map(({ sessionId, sessionPath }) => ({ sessionId, sessionPath })) : []);
}
function openRunSession(host: PluginUIHost, run: SessionLink) {
  if (run.sessionId && host.sessions.some(session => session.sessionId === run.sessionId)) { host.focusSession(run.sessionId); host.focusComposer(); }
  else if (run.sessionPath) host.openSavedSession?.(run.sessionPath);
}
function ConnectedHome({ host, setClaimedSessions }: { host: PluginUIHost } & PluginHomeSectionProps) {
  const [snapshot, setSnapshot] = useState<HomeBoard>();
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
  const { sessions, openSavedSession } = host;
  useLayoutEffect(() => {
    setClaimedSessions(claimedFactorySessions(snapshot, { sessions, openSavedSession }));
  }, [setClaimedSessions, snapshot, sessions, openSavedSession]);
  useLayoutEffect(() => () => setClaimedSessions([]), [setClaimedSessions]);
  async function perform(action: (client: PiClient) => Promise<boolean>) {
    try { return await request(action); }
    finally { refresh(); }
  }
  return <HomeSection>
    {!snapshot ? <Text role="status" size="sm" c="dimmed">Loading Factory…</Text>
    : <FactoryHomeBoard snapshot={snapshot} canOpenSession={run => canOpenRunSession(host, run)} openSession={run => openRunSession(host, run)}
      reloadQueue={repositoryId => perform(client => client.plugin(factoryContract)["reload-queue"]({ repositoryId }))}
      cancelRun={({ repositoryId }, id) => perform(client => client.plugin(factoryContract)["cancel-run"]({ repositoryId, id }))}
      approveRun={({ repositoryId }, id, revision) => perform(client => client.plugin(factoryContract).approve({ repositoryId, id, revision }))}
      setPaused={({ repositoryId }, id, paused) => perform(client => client.plugin(factoryContract)["pause-run"]({ repositoryId, id, paused }))}
      recheckCi={({ repositoryId }, id) => perform(client => client.plugin(factoryContract)["recheck-ci"]({ repositoryId, id }))}
      retryChecks={({ repositoryId }, { id }) => perform(client => client.plugin(factoryContract)["retry-checks"]({ repositoryId, id }))}/>}
  </HomeSection>;
}
function Settings() {
  const host = useContext(Host);
  return host?.connected ? <FactorySettings host={host}/> : <Text size="sm" c="dimmed">Factory server disconnected.</Text>;
}
function ConnectedSession({ host, sessionId }: { host: PluginUIHost; sessionId: string }) {
  const [snapshot, setSnapshot] = useState<SessionRun | null>(null);
  const [refreshKey, refreshSession] = useState(0);
  const refresh = useCallback(() => refreshSession(key => key + 1), []);
  const { request } = host;
  useEffect(() => {
    let stale = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const value = await request(client => client.plugin(factoryContract)["session-run"]({ sessionId }));
        if (!stale) setSnapshot(value);
      } catch {
        if (!stale) setSnapshot(old => old && { ...old, status: "unavailable" });
      } finally { if (!stale) timer = setTimeout(() => { void poll(); }, 2_500); }
    }
    void poll();
    return () => { stale = true; clearTimeout(timer); };
  }, [sessionId, request, refreshKey]);
  return snapshot ? <FactorySessionRun key={snapshot.run.id} snapshot={snapshot} host={host} sessionId={sessionId} refresh={refresh}/> : null;
}

const web = {
  Provider,
  Settings,
  contributions: [
    { id: "software-factory.home", placement: "home.section", layout: "lead", Component: FactoryHome },
    { id: "software-factory.session", placement: "session.transcript-end", Component: FactoryTranscriptEnd },
  ],
} satisfies PluginUI<ReactNode>;
export const factoryPlugin = definePlugin({ id: "software-factory", provides: [factoryContract], web: () => web });
export { factoryContract };
