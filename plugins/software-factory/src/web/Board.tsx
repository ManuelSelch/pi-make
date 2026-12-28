import { ActionIcon, Anchor, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { IconArrowBackUp, IconArrowUpRight, IconCheck, IconCircle, IconClock, IconGitBranch, IconList, IconRobot } from "@tabler/icons-react";
import { useState } from "react";
import { phases, type Board } from "../contract.js";
import { CancellationStatus, HistoryLinks, HistoryStatus, RunEvidence, RunMenu, type RunAction, type SessionLink } from "./RunActions.js";

type Run = Board["active"][number];
type Props = { board: Board; openSession?(run: SessionLink): void; openReview?(id: string): void; retryChecks?(id: string): Promise<boolean>; runAction?(action: RunAction, id: string): Promise<boolean> };
const statusText = { unconfigured: "Configure the factory on this server.", "other-repo": "This repository isn’t configured for the factory.", unavailable: "The factory could not check for work.", ready: "" };
const duration = (since: number) => {
  const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000));
  return seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${Math.floor(seconds / 3600)}h`;
};
function Loop({ run }: { run: Run }) {
  const index = phases.indexOf(run.phase);
  const waiting = run.issue === "question" || run.replyQueued;
  return <div className="sf-map" data-blocked={!!waiting}>
    <ol className="sf-steps" aria-label="Run progress">
      {phases.map((phase, i) => {
        const failed = (run.issue === "local" && phase === "Local checks") || (run.issue === "ci" && phase === "CI on main");
        const blocked = i === index && waiting;
        const current = i === index && !blocked;
        const passed = phase === "Approval" ? run.approved === true : i < index;
        return <li key={phase} aria-current={current ? "step" : undefined} data-step={failed ? "failed" : passed ? "passed" : current ? "current" : "pending"}>
          {blocked && <span className="sf-blocked" aria-current="step"><span role={run.replyQueued ? "status" : undefined}>{run.replyQueued ? "Reply queued" : "Blocked"}</span><span className="sf-dot" aria-hidden="true"><IconCircle size={7} fill="currentColor"/></span></span>}
          <span className="sf-dot" aria-hidden="true">{failed ? "!" : passed ? <IconCheck size={11}/> : current ? <IconCircle size={7} fill="currentColor"/> : "·"}</span>
          <span>{phase}{failed && <span className="sr-only"> failed on the previous attempt</span>}</span>
        </li>;
      })}
    </ol>
    <ul className="sf-routes" aria-label="Retry paths">
      <li className="sf-return sf-return-local" data-active={run.issue === "local"}><span><IconArrowBackUp size={12} aria-hidden="true"/> Local checks fail<span className="sf-destination"> → Implementing</span></span></li>
      <li className="sf-return sf-return-ci" data-active={run.issue === "ci"}><span><IconArrowBackUp size={12} aria-hidden="true"/> Main CI fails<span className="sf-destination"> → Implementing</span></span></li>
    </ul>
  </div>;
}

function RetryChecks({ id, retry }: { id: string; retry(id: string): Promise<boolean> }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function submit() {
    setPending(true);
    setFailed(false);
    if (!await retry(id).catch(() => false)) {
      setPending(false);
      setFailed(true);
    }
  }
  return <Stack gap={4} align="start">
    <Button size="compact-sm" variant="light" loading={pending} onClick={() => void submit()}>Retry local checks</Button>
    {failed && <Text size="xs" c="orange" role="status">Could not queue local checks. Check the Factory connection and task status.</Text>}
  </Stack>;
}

function RunCard({ run, openSession, openReview, retryChecks, runAction }: Omit<Props, "board"> & { run: Run }) {
  const canOpen = openSession && (run.sessionId || run.sessionPath);
  const review = run.issue === "review";
  return <Paper p="sm" withBorder bg="var(--sf-card)">
    <Group justify="space-between" gap="xs">
      <Text size="xs" ff="monospace" c="dimmed">{run.ticket}</Text>
      <Group gap={2} wrap="nowrap">
        {canOpen && <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => openSession(run)} aria-label={run.issue === "question" ? "Open session to answer" : run.issue === "paused" ? "Open session to continue" : "Open session"}><IconArrowUpRight size={15}/></ActionIcon>}
        {runAction && <RunMenu run={run} submit={action => runAction(action, run.id)}/>}
      </Group>
    </Group>
    <Text fw={650}>{run.title}</Text>
    <Group gap={5} c="dimmed" mt={4}><IconClock size={13} aria-hidden="true"/><Text size="xs">{duration(run.since)} in this state</Text></Group>
    <RunEvidence run={run}/>
    <CancellationStatus run={run}/>
    <Loop run={run}/>
    {(review || run.reason) && <Text c="orange" size="xs">{run.reason ?? "Manual review needed."}</Text>}
    {run.canRetryChecks && retryChecks && <RetryChecks id={run.id} retry={retryChecks}/>}
    {run.issue === "approval" && openReview && <Button size="compact-sm" variant="light" onClick={() => openReview(run.id)}>Review changes</Button>}
    {run.issue === "merge" && <Text c="orange" size="xs">Resolving merge conflicts before fresh local checks.</Text>}
    {run.ciUrl && run.issue !== "question" && <Anchor href={run.ciUrl} size="xs" target="_blank" rel="noopener noreferrer">CI run</Anchor>}
  </Paper>;
}
export function FactoryBoard({ board, openSession, openReview, retryChecks, runAction }: Props) {
  const needsAttention = (run: Run) => run.issue === "question" || run.issue === "paused" || run.issue === "review" || run.issue === "approval";
  const inFlight = board.active.filter(run => !needsAttention(run));
  const needsYou = board.active.filter(needsAttention);
  return <section className="sf-panel h-full min-h-0 overflow-auto px-4 pb-8 pt-5" aria-label="Software Factory">
    <Group justify="space-between" align="start" mb="lg">
      <Stack gap={3}><Title order={2} size="h3">Factory</Title>
        <Group gap={5} c="dimmed"><IconGitBranch size={13} aria-hidden="true"/><Text size="xs">Direct to <code>{board.branch}</code></Text></Group>
      </Stack>
      {board.status === "ready" && <Text size="xs" c="dimmed" className="rounded-full border border-[var(--mantine-color-default-border)] px-3 py-1.5">{inFlight.some(run => !run.cancelling) ? "Worker active" : "Worker idle"}</Text>}
    </Group>
    {board.status !== "ready" && <Text size="sm" mb="md" c="dimmed" role="status">{statusText[board.status]}</Text>}
    {(board.status === "ready" || board.active.length > 0) && <Stack gap="lg">
      <Stack gap="xs">
        <Group gap={6}><IconRobot size={16} aria-hidden="true"/><Title order={3} size="sm">Active run</Title></Group>
        {inFlight.length ? inFlight.map(run => <RunCard key={run.id} run={run} openSession={openSession} runAction={runAction}/>) : <Paper p="sm" withBorder><Text size="sm" c="dimmed">No active run</Text></Paper>}
      </Stack>
      {!!needsYou.length && <Stack gap="xs">
        <Title order={3} size="sm">Needs attention</Title>
        {needsYou.map(run => <RunCard key={run.id} run={run} openSession={openSession} openReview={openReview} runAction={runAction} retryChecks={board.status === "ready" ? retryChecks : undefined}/>)}
      </Stack>}
      <Stack gap="xs">
        <Group gap={6}><IconList size={16} aria-hidden="true"/><Title order={3} size="sm">Queue</Title><Text size="xs" c="dimmed">{board.queue.length}</Text></Group>
        <Paper withBorder>{board.queue.length ? board.queue.map(task => <Group key={task.id} gap="sm" px="sm" py={7} className="border-b border-[var(--mantine-color-default-border)] last:border-0"><Text size="xs" ff="monospace" c="dimmed">{task.ticket}</Text><Text size="sm">{task.title}</Text></Group>) : <Text p="sm" size="sm" c="dimmed">No tasks assigned to TSF in Todo</Text>}</Paper>
      </Stack>
      {!!board.recent.length && <Stack gap="xs">
        <Title order={3} size="sm">Run history</Title>
        <Paper withBorder>{board.recent.map(run => <Group key={run.id} gap="xs" px="sm" py={7} className="border-b border-[var(--mantine-color-default-border)] last:border-0">
          <Stack gap={2} style={{ flex: 1, minWidth: 100 }}><Text size="sm">{run.title}</Text><Text size="xs" ff="monospace" c="dimmed">{run.ticket}</Text></Stack>
          <HistoryStatus run={run} branch={board.branch}/>
          <Group gap={2} wrap="nowrap"><HistoryLinks run={run} openSession={openSession}/>
            {runAction && <RunMenu run={run} allowRestart={board.status === "ready"} submit={action => runAction(action, run.id)}/>}
          </Group>
        </Group>)}</Paper>
      </Stack>}
    </Stack>}
  </section>;
}
