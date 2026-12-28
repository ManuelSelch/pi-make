import { Alert, Box, Group, Paper, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { replyLabels, type LocalOverview } from "../../../../insights-contract.js";
import type { Query } from "../../App/rpc.js";
import { Breakdown, sum } from "./Breakdown.js";

const number = new Intl.NumberFormat();
const dates = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const day = (date: string) => dates.format(new Date(date));
export const periodLabel = (period: LocalOverview["current"]) => dates.formatRange(new Date(period.start), new Date(period.end));

function DailyVolume({ current, previous }: Pick<LocalOverview, "current" | "previous">) {
  const top = 2 * Math.ceil(Math.max(2, ...current.daily, ...previous.daily) / 2);
  const points = (values: number[]) => values.map((value, i) => `${i * 580 / 29},${100 - 100 * value / top}`).join(" ");
  const currentPoints = points(current.daily);
  return <Box component="figure" m={0}>
    <Group component="figcaption" justify="space-between" gap="xs" mb="xs">
      <Title order={3} size="sm">Daily prompt volume</Title>
      <Group gap="xs">
        <Text size="xs" c="blue">Current window</Text><Text size="xs" c="dimmed">Previous window (dashed)</Text>
      </Group>
    </Group>
    <Group gap="xs" align="stretch" wrap="nowrap" role="img" aria-label={`Prompts by day. ${periodLabel(current)}: ${current.daily.join(", ")}. ${periodLabel(previous)}: ${previous.daily.join(", ")}.`}>
      <Stack justify="space-between" gap={0} aria-hidden="true"><Text size="xs">{top}</Text><Text size="xs">{top / 2}</Text><Text size="xs">0</Text></Stack>
      <svg viewBox="0 0 580 100" preserveAspectRatio="none" width="100%" height="115" aria-hidden="true">
        <path d="M0 0H580 M0 50H580 M0 100H580" stroke="var(--mantine-color-default-border)" vectorEffect="non-scaling-stroke" />
        <polygon points={`0,100 ${currentPoints} 580,100`} fill="var(--mantine-color-blue-light)" />
        <polyline points={points(previous.daily)} fill="none" stroke="var(--mantine-color-dimmed)" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
        <polyline points={currentPoints} fill="none" stroke="var(--mantine-color-blue-6)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
    </Group>
    <Group justify="space-between" pl="lg" aria-hidden="true">
      <Text size="xs" c="dimmed">Day 1</Text><Text size="xs" c="dimmed">15</Text><Text size="xs" c="dimmed">30</Text>
    </Group>
  </Box>;
}

function ActivityNumbers({ data }: { data: LocalOverview }) {
  const total = sum(data.current.daily);
  const previous = sum(data.previous.daily);
  const difference = total - previous;
  const matched = sum(data.replies.map(row => sum(row.counts)));
  return <>
    <SimpleGrid cols={{ base: 1, "340px": 3 }} type="container" spacing="xs">
      {[
        { label: periodLabel(data.current), count: total, note: "prompts" },
        { label: periodLabel(data.previous), count: previous, note: "prompts" },
        { label: `Today, ${day(data.today.date)}`, count: data.today.count, note: "excluded above" },
      ].map(({ label, count, note }, i) => <Paper key={label} withBorder p="xs" bg={i === 0 ? "var(--mantine-color-blue-light)" : undefined}>
        <Text size="xs" c="dimmed">{label}</Text><Text fw={700} size="xl">{number.format(count)}</Text><Text size="xs" c="dimmed">{note}</Text>
      </Paper>)}
    </SimpleGrid>
    <Text size="xs" fw={600}>{difference === 0 ? "No change from the previous window"
      : `${difference > 0 ? "+" : "−"}${number.format(Math.abs(difference))} prompts vs. the previous window`}</Text>
    <DailyVolume current={data.current} previous={data.previous} />
    <Stack gap="xs" component="section" aria-label="Replies after agent actions">
      <div>
        <Title order={3} size="sm">What you did after the agent</Title>
        <Text size="xs" c="dimmed">{number.format(matched)} of {number.format(total)} prompts matched a recorded agent action. Reply types are estimated.</Text>
      </div>
      {data.replies.length > 0 && <Breakdown rows={data.replies.map(row => ({ label: row.action, counts: row.counts }))}
        labels={replyLabels} mode="share" unit="replies" />}
    </Stack>
  </>;
}

export function LocalActivity({ query }: { query: Query<LocalOverview> }) {
  return <Paper component="section" withBorder p="md" aria-label="Local activity" className="min-w-0">
    <Stack gap="md">
      <div><Title order={2} size="h4">Local activity</Title><Text size="xs" c="dimmed">Two complete 30-day windows</Text></div>
      {query.error && <Alert color="red" role="alert">{query.error}</Alert>}
      {query.data ? <ActivityNumbers data={query.data} /> : !query.error && <Text size="sm" c="dimmed" role="status">{query.pending ? "Loading local activity…" : "Connect to load local activity."}</Text>}
    </Stack>
  </Paper>;
}
