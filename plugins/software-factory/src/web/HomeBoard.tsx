import { ActionIcon, Group, Select, Stack, Text } from "@mantine/core";
import { IconArrowUpRight, IconFileCheck, IconGitBranch, IconRefresh } from "@tabler/icons-react";
import { useState } from "react";
import type { Board, HomeBoard as Snapshot } from "../contract.js";
import { homeStyles } from "./home-styles.js";
import { CancellationStatus, HistoryLinks, HistoryStatus, RunEvidence, RunMenu, type RunAction, type SessionLink } from "./RunActions.js";

export type HomeRepo = Snapshot["repositories"][number];
export type HomeRun = Board["active"][number];
const statuses = ["All statuses", "Needs attention", "In progress", "Queued", "Run history"];
const columns = ["Implementing", "Merge / checks", "Approval", "Push / CI", "Done"];
export const homeStage = { Queued: 0, Implementing: 0, Merge: 1, "Local checks": 1, Approval: 2, Push: 3, "CI on main": 3, Done: 4 };
const returnLabels = { Merge: "Merge conflict", "Local checks": "Fixing local checks", Approval: "Changes requested", "CI on main": "Fixing CI failure" };
export const needsAttention = (run: HomeRun) => run.issue === "approval" || run.issue === "question" || run.issue === "paused" || run.issue === "review";
const repoFilterDefault = "all";

export type HomeBoardProps = {
  snapshot: Snapshot;
  openReview(repo: HomeRepo, run: HomeRun): void;
  openSession(run: SessionLink): void;
  runAction?(repo: HomeRepo, action: RunAction, id: string): Promise<boolean>;
  retryChecks(repo: HomeRepo, run: HomeRun): Promise<boolean>;
  reloadQueue(repositoryId: string): Promise<boolean>;
};

function RunLabel({ repository, run }: { repository: string; run: Board["queue"][number] }) {
  return <div className="sf-home-task"><strong>{run.title}</strong><div><IconGitBranch size={13} aria-hidden/> {repository}<code>{run.ticket}</code></div></div>;
}

function RunBranch({ from }: { from: NonNullable<HomeRun["returnedFrom"]> }) {
  const end = 10 + homeStage[from] * 20;
  return <div className="sf-home-branch">
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden><path d={`M${end} 0 Q${end} 16 ${end - 3} 16 H13 Q10 16 10 3`}/></svg>
    <span style={{ left: `${(10 + end) / 2}%` }}>{returnLabels[from]}</span>
  </div>;
}

export function useRetryChecks(retryChecks: () => Promise<boolean>) {
  const [retrying, setRetrying] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  async function retry() {
    setRetrying(true);
    setRetryFailed(false);
    try { setRetryFailed(!await retryChecks()); }
    catch { setRetryFailed(true); }
    finally { setRetrying(false); }
  }
  return { retry, retrying, retryFailed };
}

function RunLane({ repo, run, openReview, openSession, retryChecks, runAction }: Omit<HomeBoardProps, "snapshot"> & { repo: HomeRepo; run: HomeRun }) {
  const { retry, retrying, retryFailed } = useRetryChecks(() => retryChecks(repo, run));
  const current = run.returnedFrom ? 0 : homeStage[run.phase];
  const previous = run.returnedFrom ? homeStage[run.returnedFrom] : undefined;
  const ready = repo.board.status === "ready";
  return <article className="sf-home-lane" aria-label={`${repo.repository} ${run.ticket}`}>
    <div className="sf-home-lane-label">
      <RunLabel repository={repo.repository} run={run}/>
      {run.replyQueued && <Text size="xs" c="dimmed" role="status">Reply queued</Text>}
      {(run.issue === "question" || run.issue === "paused" || run.issue === "review") && <Text size="xs" c="dimmed">{run.issue === "question" ? "Question" : run.issue === "paused" ? "Paused — continue in session" : run.reason ?? (run.canRetryChecks ? "Checks blocked" : "Needs review")}</Text>}
      <RunEvidence run={run}/>
      <CancellationStatus run={run}/>
      {retryFailed && <Text size="xs" c="orange" role="status">Could not queue local checks.</Text>}
      <Group gap={2} className="sf-home-actions" wrap="nowrap">
        {ready && run.issue === "approval" && <ActionIcon variant="subtle" aria-label={`Review changes: ${run.ticket}`} onClick={() => openReview(repo, run)}><IconFileCheck size={17}/></ActionIcon>}
        {ready && run.canRetryChecks && <ActionIcon variant="subtle" color="orange" loading={retrying} aria-label={`Retry local checks: ${run.ticket}`} onClick={() => { void retry(); }}><IconRefresh size={17}/></ActionIcon>}
        {(run.sessionId || run.sessionPath) && <ActionIcon variant="subtle" color="gray" aria-label={`${run.issue === "question" ? "Open session to answer" : run.issue === "paused" ? "Open session to continue" : "Open session"}: ${run.ticket}`} onClick={() => openSession(run)}><IconArrowUpRight size={17}/></ActionIcon>}
        {runAction && <RunMenu run={run} repository={repo.repository} submit={action => runAction(repo, action, run.id)}/>}
      </Group>
    </div>
    <div className="sf-home-progress" data-return={previous !== undefined}>
      <ol aria-label={`Run progress: ${run.replyQueued ? "Reply queued" : run.phase}`} className="sf-home-track">
        {columns.map((label, index) => {
          const state = index === current ? needsAttention(run) || run.replyQueued ? "waiting" : "working" : index === previous ? "returned" : index < current ? "passed" : "pending";
          return <li key={label} data-state={state} aria-current={index === current ? "step" : undefined}>
            <span className="sf-home-dot" aria-hidden>{state === "passed" ? "✓" : state === "waiting" || state === "returned" ? "!" : ""}</span>
            <span className="sf-home-sr">{index === current ? `${run.phase}${state === "waiting" ? " (waiting)" : ""}` : label}</span>
          </li>;
        })}
      </ol>
      {run.returnedFrom && <RunBranch from={run.returnedFrom}/>}
    </div>
  </article>;
}

export function FactoryHomeBoard({ snapshot, ...actions }: HomeBoardProps) {
  const { runAction, openSession, reloadQueue } = actions;
  const [selectedRepo, selectRepo] = useState(repoFilterDefault);
  const [status, setStatus] = useState(statuses[0]!);
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const repoFilter = snapshot.repositories.length === 1 ? snapshot.repositories[0]!.repositoryId
    : snapshot.repositories.some(repo => selectedRepo === repo.repositoryId) ? selectedRepo : repoFilterDefault;
  const repos = snapshot.repositories.filter(repo => repoFilter === repoFilterDefault || repo.repositoryId === repoFilter);
  const reload = async () => {
    if (reloading || repoFilter === repoFilterDefault) return;
    setReloading(true);
    setReloadFailed(false);
    try { setReloadFailed(!await reloadQueue(repoFilter)); }
    catch { setReloadFailed(true); }
    finally { setReloading(false); }
  };
  const runs = repos.flatMap(repo => repo.board.active.map(run => ({ repo, run })));
  const visible = [...runs.filter(({ run }) => needsAttention(run) && (status === statuses[0] || status === statuses[1])),
    ...runs.filter(({ run }) => !needsAttention(run) && (status === statuses[0] || status === statuses[2]))];
  const queued = status === statuses[0] || status === statuses[3] ? repos.flatMap(repo => repo.board.queue.map(run => ({ repo, run }))) : [];
  const recent = status === statuses[0] || status === statuses[4] ? repos.flatMap(repo => repo.board.recent.map(run => ({ repo, run }))).sort((a, b) => b.run.since - a.run.since) : [];
  return <section aria-label="Factory runs">
    <style>{homeStyles}</style>
    <Stack gap="md">
      {!!snapshot.repositories.length && <Group gap="xs">
        <Select aria-label="Repository" data={[
          ...(snapshot.repositories.length > 1 ? [{ value: repoFilterDefault, label: "All repositories" }] : []),
          ...snapshot.repositories.map(repo => ({ value: repo.repositoryId, label: repo.repository })),
        ]} value={repoFilter} onChange={value => { selectRepo(value ?? repoFilterDefault); setReloadFailed(false); }} disabled={reloading} allowDeselect={false}/>
        <ActionIcon aria-label="Reload Factory queue" variant="subtle" color="gray" size="input-sm" onClick={() => { void reload(); }}
          loading={reloading} disabled={repoFilter === repoFilterDefault || snapshot.status !== "ready"}>
          <IconRefresh size={17} aria-hidden/>
        </ActionIcon>
        <Select aria-label="Status" data={statuses} value={status} onChange={value => setStatus(value ?? statuses[0]!)} allowDeselect={false}/>
      </Group>}
      {reloadFailed && <Text role="status" c="orange" size="sm">Could not reload the Factory queue. Try again later.</Text>}
      {snapshot.status === "unavailable" && <Text role="status" c="orange" size="sm">Factory could not load its repositories.</Text>}
      {repos.filter(repo => repo.board.status === "unavailable").map(repo => <Text key={repo.repositoryId} role="status" c="orange" size="sm">{repo.repository} is unavailable.</Text>)}
      {!visible.length && !queued.length && !recent.length && snapshot.status === "ready" && <Text size="sm" c="dimmed">
        {!repos.length ? "Configure Factory from a session in a mapped repository." : (snapshot.repositories.length > 1 && repoFilter !== repoFilterDefault) || status !== statuses[0] ? "No runs match these filters." : "No Factory runs yet."}
      </Text>}
      {/* Keep the scroll region itself in the Tab order: WebKit skips it without an explicit focus stop. */}
      {!!visible.length && <section className="sf-home-panel sf-home-scroll" aria-label="Active run graph" tabIndex={0 /* NOSONAR: S6845 */}>
        <div className="sf-home-grid">
          <div className="sf-home-head" aria-hidden><strong>Workflow</strong>{columns.map(label => <span key={label}>{label}</span>)}</div>
          {visible.map(({ repo, run }) => <RunLane key={`${repo.repositoryId}/${run.id}`} repo={repo} run={run} {...actions}/>)}
        </div>
      </section>}
      {!!queued.length && <section aria-label="Queued">
        <Text component="h2" size="sm" fw={600} mb="xs">Queued</Text>
        <div className="sf-home-panel">{queued.map(({ repo, run }) => <div className="sf-home-list-row" key={`${repo.repositoryId}/${run.id}`}>
          <RunLabel repository={repo.repository} run={run}/>
        </div>)}</div>
      </section>}
      {!!recent.length && <section aria-label="Run history">
        <Text component="h2" size="sm" fw={600} mb="xs">Run history</Text>
        <div className="sf-home-panel">{recent.map(({ repo, run }) => <div className="sf-home-list-row sf-home-history-row" key={`${repo.repositoryId}/${run.id}`}>
          <RunLabel repository={repo.repository} run={run}/>
          <HistoryStatus run={run} branch={repo.board.branch}/>
          <Group gap={2} wrap="nowrap"><HistoryLinks run={run} openSession={openSession}/>
            {runAction && <RunMenu run={run} repository={repo.repository} allowRestart={repo.board.status === "ready"} submit={action => runAction(repo, action, run.id)}/>}
          </Group>
        </div>)}</div>
      </section>}
    </Stack>
  </section>;
}
