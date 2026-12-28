import { Accordion, Badge, Button, Group, Paper, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import type { Decision, Measurement, Tracked } from "../../../../tracking-contract.js";

function ratio(value: Measurement | null) {
  return value?.events ? `${value.failures} / ${value.events} · ${(100 * value.failures / value.events).toFixed(1)}%` : "No observations yet";
}
function Dates({ value }: { value: Measurement }) {
  return <Text size="xs" c="dimmed">{value.start} – {value.end}</Text>;
}
export function InvestigationCard({ item, disabled, decide }: {
  item: Tracked; disabled: boolean; decide: (action: Decision["action"]) => void;
}) {
  const { stage, history, baseline, after, metric } = item;
  const tracking = stage === "Tracking";
  const remaining = item.minimum - (after?.events ?? 0);
  return <Paper p="md" withBorder component="article" aria-label={item.title}><Stack gap="sm">
    <Group justify="space-between"><Text c="dimmed" size="xs">{item.project.label}</Text>
      <Badge variant="light" color={stage === "Evaluated" ? "teal" : tracking ? "orange" : "blue"}>{history.at(-1)?.outcome ?? stage}</Badge>
    </Group>
    <Title order={3} size="h4">{item.title}</Title>
    <Text size="sm">{item.summary}</Text>
    <Text size="sm"><b>Change: </b>{item.change}</Text>
    <Paper bg="var(--mantine-color-default-hover)" p="sm"><Stack gap={6}>
      <Text size="xs" c="dimmed">{"manual" in metric ? `${metric.manual} · manual counts` : `${metric.operation} · failed calls / attempts`}</Text>
      <SimpleGrid type="container" cols={{ base: 1, "30em": 3 }}>
        <div><Text size="xs" c="dimmed">Baseline</Text><Text size="sm" fw={600}>{ratio(baseline)}</Text><Dates value={baseline} /></div>
        <div><Text size="xs" c="dimmed">Target</Text><Text size="sm" fw={600}>≤ {item.targetPercent}% after {item.minimum} observations</Text></div>
        <div><Text size="xs" c="dimmed">After change</Text><Text size="sm" fw={600}>{item.implemented ? ratio(after) : "—"}</Text>{after && <Dates value={after} />}</div>
      </SimpleGrid>
      {tracking && remaining > 0 && <Text size="xs" c="orange">Insufficient evidence · {remaining} more observations needed</Text>}
    </Stack></Paper>
    <Accordion multiple chevronPosition="left">
      <Accordion.Item value="evidence"><Accordion.Control>Evidence ({item.evidence.length})</Accordion.Control>
        <Accordion.Panel><Stack gap="xs">{item.evidence.map(row => <div key={row.id}>
          <Text size="xs" c="dimmed">{row.date} / {row.worktree} / {row.session.slice(0, 12)}</Text>
          <Text size="sm" className="break-words">{row.excerpt ?? "Excerpt no longer available"}</Text>
        </div>)}<Text size="sm" c="dimmed">{item.counter}</Text></Stack></Accordion.Panel>
      </Accordion.Item>
      <Accordion.Item value="history"><Accordion.Control>History</Accordion.Control><Accordion.Panel>
        {history.map((event, index) => <Text key={index} size="sm">{event.date} · {event.outcome ?? (event.stage === "Tracking" && event.note ? "Implemented" : event.stage)}{event.snapshot && ` · ${ratio(event.snapshot)}`}{event.note && ` · ${event.note}`}</Text>)}
      </Accordion.Panel></Accordion.Item>
    </Accordion>
    <Group gap="xs" justify="end">
      {stage === "Proposed" && <><Button disabled={disabled} variant="subtle" color="gray" size="xs" onClick={() => decide("dismiss")}>Dismiss</Button>
        <Button disabled={disabled} size="xs" onClick={() => decide("accept")}>Accept proposal</Button></>}
      {stage === "Accepted" && <><Button disabled={disabled} variant="subtle" color="gray" size="xs" onClick={() => decide("undo")}>Undo acceptance</Button>
        <Button disabled={disabled} size="xs" onClick={() => decide("implement")}>Mark implemented</Button></>}
      {tracking && <Button disabled={disabled} size="xs" onClick={() => decide("evaluate")}>Evaluate</Button>}
      {(stage === "Evaluated" || stage === "Dismissed") && <Button disabled={disabled} size="xs" variant="default" onClick={() => decide("reopen")}>Reopen</Button>}
    </Group>
  </Stack></Paper>;
}
