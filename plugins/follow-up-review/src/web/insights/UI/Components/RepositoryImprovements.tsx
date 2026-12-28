import { Alert, Badge, Button, Group, Paper, SegmentedControl, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import { useId, useState } from "react";
import type { Feedback, Improvement, RepositoryAnalysis } from "../../../../analysis-contract.js";
import type { Query } from "../../App/rpc.js";
import { EvidenceRows } from "./EvidenceRows.js";

type Evidence = Improvement["evidence"][number] & { decision?: string; projectLabel?: string };
const sourceLocation = (source: string) => {
  const url = new URL(source);
  return `${decodeURIComponent(url.pathname.split("/").at(-1) ?? "")}${url.hash.replace(/^#L/, ":")}`;
};

function Excerpts({ rows }: { rows: Evidence[] }) {
  return <Stack gap="sm">{rows.map(row => <Stack key={row.id} gap={4}>
    <Text size="xs" fw={600}>{row.projectLabel && `${row.projectLabel} / `}{row.session.label} / {row.worktree.label}{row.decision ? ` / ${row.decision}` : ""}</Text>
    <Text c="dimmed" size="xs" className="break-all">{sourceLocation(row.source)}</Text>
    {row.id.startsWith("trace:") ? <Text size="sm">{row.reply}</Text> : <EvidenceRows rows={[
      ...(row.request ? [{ role: "user" as const, text: row.request }] : []),
      ...(row.assistant ? [{ role: "assistant" as const, text: row.assistant }] : []),
      { role: "user", text: row.reply },
    ]} />}
  </Stack>)}</Stack>;
}

function ImprovementCard({ item, onChange, saving }: { item: Improvement; onChange: (feedback: Feedback | null) => void; saving: boolean }) {
  const [open, setOpen] = useState(false);
  const evidenceId = useId();
  const measured = item.id.startsWith("suggestion:auto-");
  return <Paper p="md" withBorder component="article">
    <Stack gap="sm">
      <Group gap="xs">
        <Badge variant="light" color={item.kind === "Prompt" ? "teal" : item.kind === "Classifier" ? "gray" : "blue"}>{item.kind}</Badge>
        <Text size="xs" c="dimmed">{item.sessions === 1 ? "1 session, not a recurring pattern" : `${item.sessions} independent sessions`} / {item.episodes} {measured ? "events" : item.episodes === 1 ? "episode" : "episodes"}</Text>
      </Group>
      <Title order={4} size="h4">{item.title}</Title>
      <SimpleGrid cols={{ base: 1, "580px": 3 }} type="container" spacing="xs">
        {[{ label: measured ? "Observed" : "You did", text: item.user }, { label: "Agent or tool did", text: item.agent }, { label: "Try next", text: item.next }].map(({ label, text }) => <Paper key={label} withBorder p="xs">
          <Text size="xs" c="dimmed">{label}</Text><Text size="sm">{text}</Text>
        </Paper>)}
      </SimpleGrid>
      <Group justify="space-between" gap="xs">
        <Button size="xs" variant="subtle" color="gray" aria-expanded={open} aria-controls={open ? evidenceId : undefined}
          rightSection={<IconChevronDown size={14} />} onClick={() => setOpen(!open)}>Evidence</Button>
        <Group gap="xs">
          {item.feedback ? <Button size="xs" variant="default" disabled={saving} onClick={() => onChange(null)}>Return to review</Button> : <>
            <Button size="xs" variant="default" disabled={saving} onClick={() => onChange("dismissed")}>Dismiss</Button>
            <Button size="xs" variant="light" disabled={saving} onClick={() => onChange("kept")}>Keep for review</Button>
          </>}
        </Group>
      </Group>
      {open && <Stack id={evidenceId} gap="sm">
        <Text size="xs"><Text span fw={600}>{measured ? "Local diagnostics: " : "Reviewer checked: "}</Text>{item.checked}</Text>
        <Excerpts rows={item.evidence} />
      </Stack>}
    </Stack>
  </Paper>;
}

type Approval = RepositoryAnalysis["projects"][number]["approvals"][number];
type SharedApproval = Omit<Approval, "examples"> & { examples: Evidence[] };

function sharedApprovals(projects: RepositoryAnalysis["projects"]) {
  const totals = new Map<string, SharedApproval>();
  for (const { project, approvals } of projects) {
    for (const row of approvals) {
      const current = totals.get(row.feature);
      const examples = row.examples.map(example => ({ ...example, projectLabel: project.label }));
      if (!current) {
        totals.set(row.feature, { ...row, examples });
        continue;
      }
      for (const key of ["direct", "afterDiscussion", "revisedAndApproved", "revisedNotApproved", "open", "observed"] as const) {
        current[key] += row[key];
      }
      current.examples.push(...examples);
    }
  }
  return [...totals.values()].sort((a, b) => b.observed - a.observed || a.feature.localeCompare(b.feature));
}

function MockupApprovals({ rows }: { rows: SharedApproval[] }) {
  const [feature, setFeature] = useState<string | null>(null);
  const examples = rows.find(row => row.feature === feature)?.examples;
  return <Paper p="md" withBorder component="section" aria-label="Mockup approvals">
    <Stack gap="xs">
      <Title order={4} size="h4">Mockup approvals</Title>
      <Table.ScrollContainer minWidth={720}>
        <Table verticalSpacing="xs">
          <Table.Thead><Table.Tr>{["Feature", "First reply", "After questions", "Revised and approved", "Revisions, no approval", "No decision", "Observed"].map(label => <Table.Th scope="col" key={label}>{label}</Table.Th>)}</Table.Tr></Table.Thead>
          <Table.Tbody>{rows.map(row => <Table.Tr key={row.feature}>
            <Table.Th scope="row"><Button size="compact-xs" variant="subtle" color="gray" aria-expanded={feature === row.feature}
              onClick={() => setFeature(feature === row.feature ? null : row.feature)}>{row.feature}</Button></Table.Th>
            <Table.Td>{row.direct}</Table.Td><Table.Td>{row.afterDiscussion}</Table.Td><Table.Td>{row.revisedAndApproved}</Table.Td>
            <Table.Td>{row.revisedNotApproved}</Table.Td><Table.Td>{row.open}</Table.Td><Table.Td>{row.observed}</Table.Td>
          </Table.Tr>)}</Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {examples && <Excerpts rows={examples} />}
      {rows.filter(row => row.observed >= 10 && row.direct === row.observed).map(row => <Text key={row.feature} size="xs">
        Review your gate for {row.feature}: {row.direct} observed first-reply approvals. Confirm the examples and define a low-risk trial before changing any rule.
      </Text>)}
    </Stack>
  </Paper>;
}

type Filter = "open" | Feedback;
export function RepositoryImprovements({ query, saving, feedbackError, onFeedback }: {
  query: Query<RepositoryAnalysis>; saving: boolean; feedbackError?: string;
  onFeedback: (project: string, signal: string, value: Feedback | null) => void;
}) {
  const [filter, setFilter] = useState<Filter>("open");
  const projects = query.data?.projects ?? [];
  const coverage = query.data?.coverage;
  const approvals = filter === "open" ? sharedApprovals(projects) : [];
  const hasImprovements = projects.some(row => row.improvements.some(item => (item.feedback ?? "open") === filter));
  return <Stack gap="sm" component="section" aria-label="Repository improvements">
    <Group justify="space-between" align="start">
      <Title order={2} size="h4">Repository improvements</Title>
      {projects.some(row => row.improvements.length) && <SegmentedControl size="xs" value={filter} onChange={value => setFilter(value as Filter)}
        data={[{ value: "open", label: "To review" }, { value: "kept", label: "Kept" }, { value: "dismissed", label: "Dismissed" }]} />}
    </Group>
    {coverage && <Text size="xs" c="dimmed">{coverage.sessions} sessions / {coverage.worktrees} worktrees / {coverage.followUps} follow-ups / {coverage.reviewed} Jev reviews</Text>}
    {query.data?.storageWarning && <Alert color="orange">{query.data.storageWarning}</Alert>}
    {(query.error || feedbackError) && <Alert color="orange" role="alert">{query.error ?? feedbackError}</Alert>}
    {query.pending && !query.data && <Text size="xs" c="dimmed" role="status">Checking local episodes…</Text>}
    {query.data && !hasImprovements && <Text size="xs" c="dimmed">{filter === "open" ? "No evidence-backed recommendations to review in this scope." : "Nothing in this list yet."}</Text>}
    {projects.map(({ project, improvements }) => {
      const visible = improvements.filter(item => (item.feedback ?? "open") === filter);
      if (!visible.length) return null;
      return <Stack key={project.id} component="section" aria-label={`Improvements for ${project.label}`} gap="sm">
        <Title order={3} size="sm" c="dimmed">{project.label}</Title>
        {visible.map(item => <ImprovementCard key={item.id} item={item} saving={saving} onChange={value => onFeedback(project.id, item.id, value)} />)}
      </Stack>;
    })}
    {approvals.length > 0 && <MockupApprovals rows={approvals} />}
  </Stack>;
}
