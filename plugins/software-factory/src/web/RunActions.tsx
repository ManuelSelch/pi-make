import { ActionIcon, Badge, Button, Group, Menu, Modal, Stack, Text } from "@mantine/core";
import { IconArrowUpRight, IconBan, IconDots, IconPlayerPlay, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import type { Board } from "../contract.js";

export type RunAction = "cancel-run" | "remove-run" | "restart-run";
export type HistoryRun = Board["recent"][number];
export type SessionLink = Pick<Board["active"][number], "sessionId" | "sessionPath">;
type Run = Board["active"][number] | HistoryRun;
const actions = {
  "cancel-run": { label: "Cancel run", icon: IconBan, danger: true, description: "Factory will stop work on this run. Other runs are unaffected. The session, branch and worktree are kept." },
  "remove-run": { label: "Remove from history", icon: IconTrash, danger: true, description: "Only this history entry will be removed. The Kaneo task, session, branch and worktree are kept." },
  "restart-run": { label: "Restart run", icon: IconPlayerPlay, danger: false, description: "Queue a new run for this task. The cancelled run and its session and worktree are kept." },
} satisfies Record<RunAction, object>;

export function RunMenu({ run, repository, submit, allowRestart = true }: { run: Run; repository?: string; submit(action: RunAction): Promise<boolean>; allowRestart?: boolean }) {
  const [selected, select] = useState<RunAction>();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const options: RunAction[] = "outcome" in run ? [
    ...(run.canRestart && allowRestart ? ["restart-run" as const] : []), "remove-run",
  ] : ["cancel-run"];
  const current = selected && actions[selected];
  function close() {
    if (!pending) select(undefined);
  }
  async function confirm(action: RunAction) {
    setPending(true);
    setFailed(false);
    try {
      if (await submit(action)) select(undefined);
      else setFailed(true);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }
  if ("cancelling" in run && run.cancelling) return null;
  return <>
    <Menu position="bottom-end" withinPortal>
      <Menu.Target><ActionIcon color="gray" variant="subtle" size="sm" aria-label={`Run actions: ${repository ? `${repository} ` : ""}${run.ticket}`}><IconDots size={17}/></ActionIcon></Menu.Target>
      <Menu.Dropdown>{options.map(action => {
        const { label, icon: Icon, danger } = actions[action];
        return <Menu.Item key={action} color={danger ? "red" : undefined} leftSection={<Icon size={15}/>} onClick={() => { setFailed(false); select(action); }}>{label}</Menu.Item>;
      })}</Menu.Dropdown>
    </Menu>
    <Modal opened={!!current} onClose={close} title={current && `${current.label}?`} centered
      closeOnEscape={!pending} closeOnClickOutside={!pending} withCloseButton={!pending}>
      {selected && current && <Stack gap="sm">
        <div><Text fw={600}>{run.title}</Text><Text size="xs" c="dimmed">{repository ? `${repository} / ` : ""}{run.ticket}</Text></div>
        <Text size="sm">{current.description}{selected === "cancel-run" && "phase" in run && run.phase === "Push" &&
          " Factory will check what reached the remote. Published commits and remote CI are not affected."}</Text>
        {failed && <Text role="alert" size="sm" c="orange">That action could not be completed. Check the run and its Factory connection.</Text>}
        <Group justify="flex-end">
          <Button size="compact-sm" variant="default" data-autofocus disabled={pending} onClick={close}>Keep run</Button>
          <Button size="compact-sm" color={current.danger ? "red" : undefined} loading={pending} onClick={() => void confirm(selected)}>{current.label}</Button>
        </Group>
      </Stack>}
    </Modal>
  </>;
}

export function CancellationStatus({ run }: { run: Board["active"][number] }) {
  return run.cancelling ? <Text size="xs" c="dimmed" role="status">{run.confirmingPush ? "Confirming push outcome…" : "Stopping run…"}</Text> : null;
}

const comparisonLabels = {
  task: "task changes", incremental: "changes since the last successful check", full: "full run; no usable comparison",
};
const suiteLabels = {
  passed: "Ran (passed)", failed: "Ran (not passed)", reused: "Reused (unaffected, previously passed)",
  skipped: "Skipped (unaffected)", "not-run": "Not run (checks did not complete)",
};

export function RunEvidence({ run }: { run: Pick<Board["active"][number], "approved" | "localChecks"> }) {
  const checks = run.localChecks;
  return <>
    {run.approved && <Text size="xs" c="dimmed">Run approved</Text>}
    {checks && <Text size="xs" c="dimmed">
      Local checks ({comparisonLabels[checks.mode]}): {Object.entries(suiteLabels).flatMap(([status, label]) => {
        const names = checks.suites.filter(suite => suite.status === status).map(suite => suite.name);
        return names.length ? [`${label}: ${names.join(", ")}`] : [];
      }).join("; ")}
    </Text>}
  </>;
}

export function HistoryStatus({ run, branch }: { run: HistoryRun; branch: string }) {
  return <Group gap={6}>
    <Badge variant="light" color={run.outcome === "cancelled" ? "gray" : "teal"}>{run.outcome === "cancelled" ? "Cancelled" : "Done"}</Badge>
    <RunEvidence run={run}/>
    {run.pushOutcome && <Text size="xs" c="dimmed">{run.pushOutcome === "published" ? `Push reached ${branch}. Remote CI was not stopped.` : `The candidate was not found on remote ${branch}.`}</Text>}
  </Group>;
}

export function HistoryLinks({ run, openSession }: { run: HistoryRun; openSession?(run: SessionLink): void }) {
  return <Group gap={2} wrap="nowrap">
    {openSession && (run.sessionId || run.sessionPath) && <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => openSession(run)} aria-label={`Open session: ${run.ticket}`}><IconArrowUpRight size={15}/></ActionIcon>}
    {run.ciUrl && new URL(run.ciUrl).origin === "https://github.com" && <ActionIcon component="a" href={run.ciUrl} target="_blank" rel="noopener noreferrer" variant="subtle" color="gray" size="sm" aria-label={`Open GitHub CI run: ${run.ticket}`}><IconArrowUpRight size={15}/></ActionIcon>}
  </Group>;
}
