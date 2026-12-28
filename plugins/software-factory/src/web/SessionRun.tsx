import { Button, Group, Paper, Stack, Text } from "@mantine/core";
import { IconFileCheck, IconRefresh, IconRobot } from "@tabler/icons-react";
import { useState } from "react";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { factoryContract, type SessionRun } from "../contract.js";
import { Approval } from "./Approval.js";
import { runStation } from "./FactoryMap.js";
import { CancellationStatus, RunEvidence, RunMenu, useRetryChecks } from "./RunActions.js";

export function FactorySessionRun({ snapshot, host, sessionId, refresh }: { snapshot: SessionRun; host: PluginUIHost; sessionId: string; refresh(): void }) {
  const { run, status } = snapshot;
  const { request } = host;
  const [review, setReview] = useState(false);
  const ready = status === "ready";
  const { retry, retrying, retryFailed } = useRetryChecks(async () => {
    try { return await request(client => client.plugin(factoryContract)["retry-checks"]({ sessionId, id: run.id })); }
    finally { refresh(); }
  });
  const canReview = ready && !run.cancelling && run.issue === "approval";
  const canRetry = ready && !run.cancelling && run.canRetryChecks;
  return <Paper component="section" aria-label="Factory run in this session" withBorder p="sm" radius="md" mt="sm">
    <Stack gap="xs">
      <Group justify="space-between" align="start">
        <Group gap="xs" wrap="wrap"><IconRobot size={17} aria-hidden/><Text fw={650} size="sm">Tiny Software Factory</Text>
          <Text c="dimmed" size="xs">{run.ticket}</Text><Text c="dimmed" size="xs">{runStation(run)}</Text></Group>
        {ready && <RunMenu run={run} cancel={async () => {
          try { return await request(client => client.plugin(factoryContract)["cancel-run"]({ sessionId, id: run.id })); }
          finally { refresh(); }
        }}/>}
      </Group>
      <CancellationStatus run={run}/>
      <RunEvidence run={run}/>
      {!ready ? <Text size="sm" c="dimmed">Factory is unavailable.</Text> : run.replyQueued ? <Text size="sm" role="status">Reply queued</Text>
        : run.issue === "approval" ? <Text size="sm">Local checks passed. The candidate is ready to review before push.</Text>
        : run.issue === "paused" ? <Text size="sm">Paused — continue in session. Send a message to resume this run.</Text>
        : run.issue === "question" ? <Text size="sm">The agent is waiting for your reply.</Text>
        : run.reason && <Text size="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{run.reason}</Text>}
      {canReview && <Button size="compact-sm" w="fit-content" leftSection={<IconFileCheck size={16}/>} onClick={() => setReview(true)}>Review candidate</Button>}
      {canRetry && <Button size="compact-sm" variant="light" w="fit-content" loading={retrying} leftSection={<IconRefresh size={16}/>} onClick={() => { void retry(); }}>Retry local checks</Button>}
      {retryFailed && <Text size="xs" c="orange" role="status">Could not queue local checks.</Text>}
    </Stack>
    {review && <Approval host={host} scope={{ sessionId }} id={run.id} close={() => setReview(false)} refresh={refresh}/>}
  </Paper>;
}