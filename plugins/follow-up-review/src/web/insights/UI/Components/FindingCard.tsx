import { Alert, Badge, Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import type { EvidenceRow, Finding } from "../../../../insights-contract.js";
import type { Query } from "../../App/rpc.js";
import { EvidenceRows } from "./EvidenceRows.js";

export function FindingCard({ finding, open, onToggle, evidence, evidenceId }: {
  finding: Finding; open: boolean; onToggle: () => void; evidence: Query<EvidenceRow[]>; evidenceId: string;
}) {
  const { episode, outcome, pattern, model } = finding;
  return <Paper p="sm" withBorder component="article">
    <Stack gap="xs">
      <Group justify="space-between" align="start" gap="xs">
        <Stack gap={3}>
          <Badge size="xs" variant="light" color={outcome === "Missed requirement" ? "orange" : "blue"}>{outcome}</Badge>
          <Title order={3} size="sm">{episode.title}</Title>
          {pattern && <Text size="xs">{pattern}</Text>}
          <Text size="xs" c="dimmed">{episode.worktree.label} / {episode.session.label} / {episode.date}</Text>
        </Stack>
        <Button size="compact-xs" variant="subtle" rightSection={<IconChevronDown size={14} />}
          aria-label={`${open ? "Hide" : "Show"} evidence for ${episode.title}`} aria-expanded={open} aria-controls={open ? evidenceId : undefined}
          onClick={onToggle}>{open ? "Hide evidence" : "Show evidence"}</Button>
      </Group>
      {open && <Stack gap="xs" id={evidenceId}>
        <Text size="xs" c="dimmed">Provider: {model.provider} / Model: {model.model} / Rubric: {model.rubric}</Text>
        {evidence.error && <Alert color="red" role="alert">{evidence.error}</Alert>}
        {evidence.data?.length ? <EvidenceRows rows={evidence.data} /> : !evidence.error &&
          <Text size="xs" c="dimmed" role="status">{evidence.pending ? "Loading evidence…" : evidence.data ? "No evidence is available." : "Connect to load evidence."}</Text>}
      </Stack>}
    </Stack>
  </Paper>;
}
