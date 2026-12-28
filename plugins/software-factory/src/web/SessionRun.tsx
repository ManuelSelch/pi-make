import { Button, Group, Paper, Stack, Text } from "@mantine/core";
import { IconRefresh, IconRobot } from "@tabler/icons-react";
import type { PiClient } from "@manuelselch/pi-sdk";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { factoryContract, type SessionRun } from "../contract.js";
import { returnLabels, runStation } from "./FactoryMap.js";
import { approvalRevision, CancellationStatus, RunCI, RunEvidence, RunMenu, useRunAction } from "./RunActions.js";

export function FactorySessionRun({ snapshot, host, sessionId, refresh }: { snapshot: SessionRun; host: PluginUIHost; sessionId: string; refresh(): void }) {
  const { run, status } = snapshot;
  const { request } = host;
  const ready = status === "ready";
  const revision = approvalRevision(run);
  const input = { sessionId, id: run.id };
  async function perform(action: (client: PiClient) => Promise<boolean>) {
    try { return await request(action); }
    finally { refresh(); }
  }
  const approve = useRunAction(() => revision ? perform(client => client.plugin(factoryContract).approve({ ...input, revision })) : Promise.resolve(false));
  const retry = useRunAction(() => perform(client => client.plugin(factoryContract)["retry-checks"](input)));
  const recheck = useRunAction(() => perform(client => client.plugin(factoryContract)["recheck-ci"](input)));
  const canAct = ready && !run.cancelling;
  return <Paper component="section" aria-label="Factory run in this session" withBorder p="sm" radius="md" mt="sm">
    <Stack gap="xs">
      <Group justify="space-between" align="start">
        <Group gap="xs" wrap="wrap"><IconRobot size={17} aria-hidden/><Text fw={650} size="sm">Tiny Software Factory</Text>
          <Text c="dimmed" size="xs">{run.ticket}</Text><Text c="dimmed" size="xs">{runStation(run)}</Text></Group>
        {ready && <Group gap={2} wrap="nowrap"><RunMenu run={run} inlinePause cancel={() => perform(client => client.plugin(factoryContract)["cancel-run"](input))}
          setPaused={paused => perform(client => client.plugin(factoryContract)["pause-run"]({ ...input, paused }))}/></Group>}
      </Group>
      <CancellationStatus run={run}/>
      <RunEvidence run={run}/>
      <RunCI run={run}/>
      {run.paused && <Text size="sm" role="status">Publication paused</Text>}
      {run.returnedFrom && <Text size="xs" c="dimmed">{returnLabels[run.returnedFrom]}</Text>}
      {!ready ? <Text size="sm" c="dimmed">Factory is unavailable.</Text> : run.replyQueued ? <Text size="sm" role="status">Reply queued</Text>
        : run.issue === "paused" ? <Text size="sm">Paused — continue in session. Send a message to resume this run.</Text>
        : run.issue === "question" ? <Text size="sm">The agent is waiting for your reply.</Text>
        : run.reason && <Text size="sm" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{run.reason}</Text>}
      {canAct && run.canRecheckCi && <Text size="sm">Send a message to continue this run.</Text>}
      {canAct && revision && <Button size="compact-sm" w="fit-content" loading={approve.pending} onClick={() => void approve.invoke()}>Approve run</Button>}
      {canAct && run.canRetryChecks && <Button size="compact-sm" variant="light" w="fit-content" loading={retry.pending} leftSection={<IconRefresh size={16}/>} onClick={() => void retry.invoke()}>Retry local checks</Button>}
      {canAct && run.canRecheckCi && <Button size="compact-sm" variant="light" w="fit-content" loading={recheck.pending} leftSection={<IconRefresh size={16}/>} onClick={() => void recheck.invoke()}>Recheck CI</Button>}
      {approve.failed && <Text size="xs" c="orange" role="status">Could not approve this run.</Text>}
      {retry.failed && <Text size="xs" c="orange" role="status">Could not queue local checks.</Text>}
      {recheck.failed && <Text size="xs" c="orange" role="status">Could not recheck CI.</Text>}
    </Stack>
  </Paper>;
}