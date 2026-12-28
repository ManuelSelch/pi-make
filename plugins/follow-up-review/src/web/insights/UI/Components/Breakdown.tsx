import { Box, Group, Stack, Text } from "@mantine/core";

export const sum = (values: number[]) => values.reduce((total, count) => total + count, 0);
const colors = ["blue", "orange", "teal", "grape", "gray"];
export const barColor = (index: number) => `var(--mantine-color-${colors[index]}-6)`;

export function Breakdown({ rows, labels, unit, mode }: {
  rows: { label: string; counts: number[] }[]; labels: readonly string[]; unit: string; mode: "share" | "count";
}) {
  const max = Math.max(1, ...rows.map(row => sum(row.counts)));
  return <Stack gap="xs">
    {rows.map(({ label, counts }) => {
      const total = sum(counts);
      const description = counts.map((count, i) => `${labels[i]}: ${count}`).join(", ");
      return <Stack key={label} gap={4}>
        <Group justify="space-between" gap="xs">
          <Text size="xs" fw={600}>{label}</Text><Text size="xs" c="dimmed">{total} {unit}</Text>
        </Group>
        <Group gap={0} wrap="nowrap" h={17} bg="var(--mantine-color-default-hover)" className="overflow-hidden rounded-full"
          role="img" aria-label={`${label}: ${description}`} title={description}>
          {counts.map((count, i) => count > 0 && <Box key={labels[i]} h="100%" w={`${count / (mode === "count" ? max : total) * 100}%`} bg={barColor(i)}
            className="flex items-center justify-center overflow-hidden" aria-hidden="true">
            {count / (mode === "count" ? max : total) >= 0.18 && <Text fz={10} fw={700} c="white">{count}</Text>}
          </Box>)}
        </Group>
      </Stack>;
    })}
    <Group gap="xs">
      {labels.map((label, i) => <Group key={label} gap={4} wrap="nowrap">
        <Box h={8} w={8} bg={barColor(i)} className="rounded-sm" aria-hidden="true" />
        <Text size="xs" c="dimmed">{label}</Text>
      </Group>)}
    </Group>
  </Stack>;
}
