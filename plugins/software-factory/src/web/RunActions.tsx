import { ActionIcon, Anchor, Button, Group, Menu, Modal, Stack, Text } from "@mantine/core";
import { IconBan, IconDots, IconPlayerPause, IconPlayerPlay } from "@tabler/icons-react";
import { useState } from "react";
import type { Board } from "../contract.js";

type ActiveRun = Board["active"][number];
export type SessionLink = Pick<ActiveRun, "sessionId" | "sessionPath">;

export function RunMenu({ run, repository, cancel, setPaused, inlinePause }: { run: ActiveRun; repository?: string; cancel?(): Promise<boolean>; setPaused?(paused: boolean): Promise<boolean>; inlinePause?: boolean }) {
  const [opened, setOpened] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const pause = useRunAction(() => setPaused?.(!run.paused) ?? Promise.resolve(false));
  const canPause = setPaused && run.canPause;
  function close() {
    if (!pending) setOpened(false);
  }
  async function confirm() {
    if (!cancel) return;
    setPending(true);
    setFailed(false);
    try {
      if (await cancel()) setOpened(false);
      else setFailed(true);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }
  if (run.cancelling || (!cancel && !canPause)) return null;
  const pauseLabel = run.paused ? "Resume run" : "Pause run";
  const pauseIcon = run.paused ? <IconPlayerPlay size={15}/> : <IconPlayerPause size={15}/>;
  return <>
    {inlinePause && canPause && <ActionIcon color="gray" variant="subtle" size="sm" loading={pause.pending} aria-label={pauseLabel} onClick={() => void pause.invoke()}>{pauseIcon}</ActionIcon>}
    {(cancel || !inlinePause) && <Menu position="bottom-end" withinPortal>
      <Menu.Target><ActionIcon color="gray" variant="subtle" size="sm" loading={pause.pending} aria-label={`Run actions: ${repository ? `${repository} ` : ""}${run.ticket}`}><IconDots size={17}/></ActionIcon></Menu.Target>
      <Menu.Dropdown>
        {!inlinePause && canPause && <Menu.Item leftSection={pauseIcon} onClick={() => void pause.invoke()}>{pauseLabel}</Menu.Item>}
        {cancel && <Menu.Item color="red" leftSection={<IconBan size={15}/>} onClick={() => { setFailed(false); setOpened(true); }}>Cancel run</Menu.Item>}
      </Menu.Dropdown>
    </Menu>}
    {pause.failed && <Text size="xs" c="orange" role="status">Could not change the pause state.</Text>}
    {cancel && <Modal opened={opened} onClose={close} title="Cancel run?" centered closeOnEscape={!pending} closeOnClickOutside={!pending} withCloseButton={!pending}>
      <Stack gap="sm">
        <div><Text fw={600}>{run.title}</Text><Text size="xs" c="dimmed">{repository ? `${repository} / ` : ""}{run.ticket}</Text></div>
        <Text size="sm">Factory will stop work on this run. Other runs are unaffected. The session, branch and worktree are kept.{run.phase === "Push" &&
          " Factory will check what reached the remote. Published commits and remote CI are not affected."}</Text>
        {failed && <Text role="alert" size="sm" c="orange">That action could not be completed. Check the run and its Factory connection.</Text>}
        <Group justify="flex-end">
          <Button size="compact-sm" variant="default" data-autofocus disabled={pending} onClick={close}>Keep run</Button>
          <Button size="compact-sm" color="red" loading={pending} onClick={() => void confirm()}>Cancel run</Button>
        </Group>
      </Stack>
    </Modal>}
  </>;
}

export function useRunAction(action: () => Promise<boolean>) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function invoke() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try { setFailed(!await action()); }
    catch { setFailed(true); }
    finally { setPending(false); }
  }
  return { invoke, pending, failed };
}

export function approvalRevision(run: ActiveRun) {
  return run.issue === "approval" && !run.cancelling ? run.approvalRevision : undefined;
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

const ciStatuses = { running: "Running", green: "Passed", failed: "Failed" };

export function RunCI({ run }: { run: Pick<ActiveRun, "featureBranch" | "branchCiStatus" | "branchCiUrl" | "ciUrl"> }) {
  const branchCI = run.branchCiStatus ? `Branch CI: ${ciStatuses[run.branchCiStatus]}` : "Branch CI";
  if (!run.featureBranch && !run.branchCiStatus && !run.branchCiUrl && !run.ciUrl) return null;
  return <Group gap="xs">
    {run.featureBranch && <Text component="code" size="xs" c="dimmed" className="break-all">{run.featureBranch}</Text>}
    {run.branchCiUrl ? <Anchor size="xs" href={run.branchCiUrl} target="_blank" rel="noreferrer">{branchCI}</Anchor>
      : run.branchCiStatus && <Text size="xs" c="dimmed">{branchCI}</Text>}
    {run.ciUrl && <Anchor size="xs" href={run.ciUrl} target="_blank" rel="noreferrer">CI on main</Anchor>}
  </Group>;
}

export function CancellationStatus({ run }: { run: ActiveRun }) {
  return run.cancelling ? <Text size="xs" c="dimmed" role="status">{run.confirmingPush ? "Confirming push outcome…" : "Stopping run…"}</Text> : null;
}
