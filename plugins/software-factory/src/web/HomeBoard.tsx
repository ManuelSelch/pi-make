import { ActionIcon, Button, Group, Select, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconArrowUpRight, IconChevronDown, IconFileCheck, IconGitBranch, IconMapPin, IconRefresh } from "@tabler/icons-react";
import { useId, useState, type ReactNode } from "react";
import type { Board, HomeBoard as Snapshot } from "../contract.js";
import { FactoryMap, returnLabels, runStation, stations, type Station } from "./FactoryMap.js";
import { homeStyles } from "./home-styles.js";
import { approvalRevision, CancellationStatus, RunCI, RunEvidence, RunMenu, useRunAction, type SessionLink } from "./RunActions.js";

export type HomeRepo = Snapshot["repositories"][number];
export type HomeRun = Board["active"][number];
const statuses = ["All statuses", "Needs attention", "In progress", "Queued"] as const;
const [allStatuses, attention, progress, queuedStatus] = statuses;
const allRepos = "all";
const needsAttention = (run: HomeRun) => run.paused || run.canRecheckCi || run.issue === "approval" || run.issue === "question" || run.issue === "paused" || run.issue === "review";
const hasSession = (run: SessionLink) => !!(run.sessionId || run.sessionPath);

type Actions = {
  approveRun(repo: HomeRepo, id: string, revision: string): Promise<boolean>;
  setPaused(repo: HomeRepo, id: string, paused: boolean): Promise<boolean>;
  recheckCi(repo: HomeRepo, id: string): Promise<boolean>;
  openSession(run: SessionLink): void;
  canOpenSession?(run: SessionLink): boolean;
  cancelRun?(repo: HomeRepo, id: string): Promise<boolean>;
  retryChecks(repo: HomeRepo, run: HomeRun): Promise<boolean>;
  reloadQueue(repositoryId: string): Promise<boolean>;
};
export type HomeBoardProps = Actions & { snapshot: Snapshot };

function RunLabel({ repository, run, stage }: { repository: string; run: Board["queue"][number]; stage?: Station }) {
  return <div className="sf-home-task"><strong>{run.title}</strong><div><IconGitBranch size={13} aria-hidden/> {repository}<code>{run.ticket}</code>{stage && <span>{stage}</span>}</div></div>;
}

function RunRow({ repo, run, actions, pinned, pin }: { repo: HomeRepo; run: HomeRun; actions: Actions; pinned: boolean; pin(): void }) {
  const { approveRun, openSession, retryChecks, cancelRun, setPaused, recheckCi, canOpenSession = hasSession } = actions;
  const sessionAvailable = canOpenSession(run);
  const revision = approvalRevision(run);
  const approve = useRunAction(() => revision ? approveRun(repo, run.id, revision) : Promise.resolve(false));
  const retry = useRunAction(() => retryChecks(repo, run));
  const recheck = useRunAction(() => recheckCi(repo, run.id));
  const ready = repo.board.status === "ready";
  const canAct = ready && !sessionAvailable && !run.cancelling && !run.paused;
  const issue = run.replyQueued ? "Reply queued" : run.paused ? undefined : run.issue === "question" ? "Question" : run.issue === "paused" ? "Paused — continue in session" : run.issue === "approval" ? "Needs approval" : run.issue === "review" ? run.canRetryChecks ? "Checks blocked" : "Needs review" : undefined;
  return <article className="sf-home-list-row" aria-label={`${repo.repository} ${run.ticket}`}>
    <div>
      <RunLabel repository={repo.repository} run={run} stage={runStation(run)}/>
      {issue && <Text size="xs" c="dimmed" role={run.replyQueued ? "status" : undefined}>{issue}</Text>}
      {run.paused && <Text size="xs" c="dimmed" role="status">Paused</Text>}
      <RunEvidence run={run}/>
      <RunCI run={run}/>
      <CancellationStatus run={run}/>
      {approve.failed && <Text size="xs" c="orange" role="status">Could not approve this run.</Text>}
      {retry.failed && <Text size="xs" c="orange" role="status">Could not queue local checks.</Text>}
      {recheck.failed && <Text size="xs" c="orange" role="status">Could not recheck CI.</Text>}
      {run.returnedFrom && <Text size="xs" c="dimmed">{returnLabels[run.returnedFrom]}</Text>}
    </div>
    <Group gap={2} wrap="nowrap" className="sf-home-actions">
      {ready && <ActionIcon variant={pinned ? "light" : "subtle"} color={pinned ? "blue" : "gray"} aria-label={`Locate ${run.ticket} on Factory map`} aria-pressed={pinned} onClick={pin}><IconMapPin size={16}/></ActionIcon>}
      {sessionAvailable && <ActionIcon variant="subtle" color="gray" aria-label={`${run.issue === "question" ? "Open session to answer" : "Open session"}: ${run.ticket}`} onClick={() => openSession(run)}><IconArrowUpRight size={17}/></ActionIcon>}
      {canAct && revision && <ActionIcon variant="subtle" aria-label={`Approve run: ${run.ticket}`} loading={approve.pending} onClick={() => void approve.invoke()}><IconFileCheck size={17}/></ActionIcon>}
      {canAct && run.canRetryChecks && <ActionIcon variant="subtle" color="orange" loading={retry.pending} aria-label={`Retry local checks: ${run.ticket}`} onClick={() => void retry.invoke()}><IconRefresh size={17}/></ActionIcon>}
      {canAct && run.canRecheckCi && <ActionIcon variant="subtle" color="orange" loading={recheck.pending} aria-label={`Recheck CI: ${run.ticket}`} onClick={() => void recheck.invoke()}><IconRefresh size={17}/></ActionIcon>}
      <RunMenu run={run} repository={repo.repository} cancel={cancelRun && (() => cancelRun(repo, run.id))} setPaused={ready ? paused => setPaused(repo, run.id, paused) : undefined}/>
    </Group>
  </article>;
}

function RunSection({ title, count, open, onToggle, children }: { title: string; count: number; open: boolean; onToggle(): void; children: ReactNode }) {
  const id = useId();
  if (!count) return null;
  return <section className="sf-home-panel" aria-label={title}>
    <UnstyledButton className="sf-home-group-toggle" aria-expanded={open} aria-controls={id} onClick={onToggle}>
      <strong>{title}</strong><span>{count}</span><IconChevronDown size={16} aria-hidden/>
    </UnstyledButton>
    <div id={id} hidden={!open}>{children}</div>
  </section>;
}

export function FactoryHomeBoard({ snapshot, ...actions }: HomeBoardProps) {
  const { reloadQueue } = actions;
  const [selectedRepo, selectRepo] = useState(allRepos);
  const [status, setStatus] = useState<string>(allStatuses);
  const [station, setStation] = useState<Station>();
  const [pinned, setPinned] = useState<string>();
  const [activeOpen, setActiveOpen] = useState(true);
  const [queueOpen, setQueueOpen] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const repoFilter = snapshot.repositories.length === 1 ? snapshot.repositories[0]!.repositoryId
    : snapshot.repositories.some(repo => selectedRepo === repo.repositoryId) ? selectedRepo : allRepos;
  const repos = snapshot.repositories.filter(repo => repoFilter === allRepos || repo.repositoryId === repoFilter);
  async function reload() {
    if (reloading || repoFilter === allRepos) return;
    setReloading(true);
    setReloadFailed(false);
    try { setReloadFailed(!await reloadQueue(repoFilter)); }
    catch { setReloadFailed(true); }
    finally { setReloading(false); }
  }
  function filterStation(next?: Station) {
    setStation(current => current === next ? undefined : next);
    setPinned(undefined);
    if (next) setActiveOpen(true);
  }
  const runs = repos.flatMap(repo => repo.board.active.filter(run => run.phase !== "Done").map(run => ({ repo, run, key: `${repo.repositoryId}/${run.id}` })));
  const active = [...runs.filter(({ run }) => needsAttention(run) && (status === allStatuses || status === attention)),
    ...runs.filter(({ run }) => !needsAttention(run) && (status === allStatuses || status === progress))];
  const queued = (status === allStatuses && !station) || status === queuedStatus ? repos.flatMap(repo => repo.board.queue.map(run => ({ repo, run }))) : [];
  const mapActive = active.filter(({ repo }) => repo.board.status === "ready");
  const counts = new Map(stations.map(name => [name, mapActive.filter(({ run }) => runStation(run) === name).length]));
  const visible = station ? mapActive.filter(({ run }) => runStation(run) === station) : active;
  const located = mapActive.find(item => item.key === pinned)?.run;
  const mapVisible = repos.length > 0 && status !== queuedStatus;
  return <section aria-label="Factory runs">
    <style>{homeStyles}</style>
    <Stack gap="md">
      <div className="sf-home-panel">
        {!!snapshot.repositories.length && <Group gap="xs" className="sf-home-filters">
          <Select aria-label="Repository" data={[
            ...(snapshot.repositories.length > 1 ? [{ value: allRepos, label: "All repositories" }] : []),
            ...snapshot.repositories.map(repo => ({ value: repo.repositoryId, label: repo.repository })),
          ]} value={repoFilter} onChange={value => { selectRepo(value ?? allRepos); setReloadFailed(false); filterStation(); }} disabled={reloading} allowDeselect={false}/>
          <Select aria-label="Status" data={[...statuses]} value={status} onChange={value => { setStatus(value ?? allStatuses); filterStation(); if (value === queuedStatus) setQueueOpen(true); }} allowDeselect={false}/>
          <ActionIcon aria-label="Reload Factory queue" variant="subtle" color="gray" size="input-sm" onClick={() => { void reload(); }}
            loading={reloading} disabled={repoFilter === allRepos || snapshot.status !== "ready"}><IconRefresh size={17} aria-hidden/></ActionIcon>
        </Group>}
        {reloadFailed && <Text className="sf-home-notice" role="status" c="orange" size="sm">Could not reload the Factory queue. Try again later.</Text>}
        {snapshot.status === "unavailable" && <Text className="sf-home-notice" role="status" c="orange" size="sm">Factory could not load its repositories.</Text>}
        {repos.filter(repo => repo.board.status === "unavailable").map(repo => <Text className="sf-home-notice" key={repo.repositoryId} role="status" c="orange" size="sm">{repo.repository} is unavailable.</Text>)}
        {!station && !visible.length && !queued.length && snapshot.status === "ready" && <Text className="sf-home-notice" size="sm" c="dimmed">
          {!repos.length ? "Configure Factory for a repository in Settings." : (snapshot.repositories.length > 1 && repoFilter !== allRepos) || status !== allStatuses ? "No runs match these filters." : "No Factory runs yet."}
        </Text>}
        {mapVisible && <FactoryMap counts={counts} filter={station} onFilter={filterStation} located={located && runStation(located)} returnedFrom={located?.returnedFrom}/>}
      </div>
      <Stack gap="md" id="sf-factory-runs">
        {station && <Group justify="space-between"><Text fw={600} size="sm" role="status">{station}: {counts.get(station) ?? 0}</Text>
          <Button size="compact-sm" variant="subtle" color="gray" onClick={() => filterStation()}>Clear filter</Button></Group>}
        {station && !visible.length && <Text c="dimmed" size="sm">No runs at this stage.</Text>}
        <RunSection title="Active runs" count={visible.length} open={activeOpen} onToggle={() => setActiveOpen(!activeOpen)}>
          {visible.map(({ repo, run, key }) => <RunRow key={key} repo={repo} run={run} actions={actions} pinned={pinned === key} pin={() => setPinned(current => current === key ? undefined : key)}/>)}
        </RunSection>
        <RunSection title="Queued" count={queued.length} open={queueOpen} onToggle={() => setQueueOpen(!queueOpen)}>
          {queued.map(({ repo, run }) => <div className="sf-home-list-row" key={`${repo.repositoryId}/${run.id}`}><RunLabel repository={repo.repository} run={run}/></div>)}
        </RunSection>
      </Stack>
    </Stack>
  </section>;
}