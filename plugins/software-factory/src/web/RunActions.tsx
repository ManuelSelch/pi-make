import { ActionIcon, Button, Group, Menu, Modal, Stack, Text } from "@mantine/core";
import { IconBan, IconDots } from "@tabler/icons-react";
import { useState } from "react";
import type { Board } from "../contract.js";

export type SessionLink = Pick<Board["active"][number], "sessionId" | "sessionPath">;

export function RunMenu({ run, repository, cancel }: { run: Board["active"][number]; repository?: string; cancel(): Promise<boolean> }) {
  const [opened, setOpened] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  function close() {
    if (!pending) setOpened(false);
  }
  async function confirm() {
    setPending(true);
    setFailed(false);
    try {
      if (await cancel()) setOpened(false);
      else setFailed(true);
    } catch { setFailed(true); }
    finally { setPending(false); }
  }
  if (run.cancelling) return null;
  return <>
    <Menu position="bottom-end" withinPortal>
      <Menu.Target><ActionIcon color="gray" variant="subtle" size="sm" aria-label={`Run actions: ${repository ? `${repository} ` : ""}${run.ticket}`}><IconDots size={17}/></ActionIcon></Menu.Target>
      <Menu.Dropdown><Menu.Item color="red" leftSection={<IconBan size={15}/>} onClick={() => { setFailed(false); setOpened(true); }}>Cancel run</Menu.Item></Menu.Dropdown>
    </Menu>
    <Modal opened={opened} onClose={close} title="Cancel run?" centered closeOnEscape={!pending} closeOnClickOutside={!pending} withCloseButton={!pending}>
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
    </Modal>
  </>;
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

export function CancellationStatus({ run }: { run: Board["active"][number] }) {
  return run.cancelling ? <Text size="xs" c="dimmed" role="status">{run.confirmingPush ? "Confirming push outcome…" : "Stopping run…"}</Text> : null;
}
