import "@mantine/core/styles.css";
import "./styles.css";
import "../dev-toolbar/embed.css";
import { Badge, Button, Collapse, createTheme, Group, MantineProvider, Paper, SegmentedControl, Select, Stack, Text, Title } from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import { Agentation } from "agentation";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { seedAgentationSettings } from "../dev-toolbar/agentation-settings";
import { suggestions, type Suggestion } from "./fixtures";

const params = new URLSearchParams(location.search);
if (params.get("embed") === "1") document.body.dataset.devPreview = "true";
if (import.meta.env.DEV) seedAgentationSettings();
const theme = createTheme({ primaryColor: "blue", defaultRadius: "sm", fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' });
type Feedback = "kept" | "dismissed";
type Filter = "open" | Feedback;

function Improvement({ item, feedback, onFeedback }: { item: Suggestion; feedback?: Feedback; onFeedback: (value?: Feedback) => void }) {
  const [expanded, setExpanded] = useState(false);
  return <Paper p="md" withBorder component="article" data-element={item.title}>
    <Stack gap="sm">
      <Group gap="xs">
        <Badge variant="light" color={item.kind === "Automation" ? "blue" : item.kind === "Prompt" ? "teal" : "gray"}>{item.kind}</Badge>
        <Text size="xs" c="dimmed">{item.evidence.length === 1 ? "1 session, classifier example" : `${item.evidence.length} independent sessions`}</Text>
      </Group>
      <Title order={3} size="h4">{item.title}</Title>
      <dl className="comparison">
        <div><dt>You did</dt><dd>{item.user}</dd></div>
        <div><dt>Agent or tool did</dt><dd>{item.agent}</dd></div>
        <div><dt>Try next</dt><dd>{item.next}</dd></div>
      </dl>
      <Group justify="space-between" gap="xs">
        <Button size="xs" variant="subtle" color="gray" aria-expanded={expanded} aria-controls={`evidence-${item.id}`} onClick={() => setExpanded(!expanded)} rightSection={<IconChevronDown size={14} />}>Evidence</Button>
        <Group gap="xs">
          {feedback ? <Button size="xs" variant="default" onClick={() => onFeedback()}>Return to review</Button> : <>
            <Button size="xs" variant="default" onClick={() => onFeedback("dismissed")}>Dismiss</Button>
            <Button size="xs" variant="light" onClick={() => onFeedback("kept")}>Keep for review</Button>
          </>}
        </Group>
      </Group>
      <Collapse expanded={expanded}>
        <Stack gap="xs" className="evidence" id={`evidence-${item.id}`}>
          {item.evidence.map(row => <div key={row.session}>
            <Text size="xs" fw={600}>{row.session} <Text span size="xs" c="dimmed">/ {row.worktree}</Text></Text>
            <Text size="xs" c="dimmed">{row.note}</Text>
          </div>)}
        </Stack>
      </Collapse>
    </Stack>
  </Paper>;
}

function Improvements() {
  const [repo, setRepo] = useState<string | null>("pi-chat");
  const [filter, setFilter] = useState<Filter>("open");
  const [feedback, setFeedback] = useState<Partial<Record<string, Feedback>>>({});
  const empty = params.get("state") === "empty";
  const rows = empty ? [] : suggestions.filter(item => (!repo || item.repo === repo) && (feedback[item.id] ?? "open") === filter);
  const projects = [...new Set(rows.map(item => item.repo))];
  return <Stack className="insights" gap="md">
    <Group justify="space-between" align="end">
      <div><Text size="sm" c="dimmed">Session Insights</Text><Title order={1} size="h3">Improvements</Title></div>
      <Select label="Repository" size="xs" w={180} value={repo} onChange={setRepo} data={["pi-chat", "pi-session-analyzer"]} placeholder="All repositories" clearable />
    </Group>
    <Group><SegmentedControl size="xs" value={filter} onChange={value => setFilter(value as Filter)} data={[{ value: "open", label: "To review" }, { value: "kept", label: "Kept" }, { value: "dismissed", label: "Dismissed" }]} /></Group>
    {!rows.length && <Paper p="md" withBorder><Text size="sm" c="dimmed">{filter === "open" ? "No improvements to review for this repository." : "Nothing in this list yet."}</Text></Paper>}
    {projects.map(project => <Stack key={project} gap="sm" component="section" aria-label={project}>
      <Title order={2} size="sm" c="dimmed">{project}</Title>
      {rows.filter(item => item.repo === project).map(item => <Improvement key={item.id} item={item} feedback={feedback[item.id]} onFeedback={value => setFeedback(prev => ({ ...prev, [item.id]: value }))} />)}
    </Stack>)}
  </Stack>;
}

createRoot(document.getElementById("root")!).render(
  <MantineProvider theme={theme} defaultColorScheme="dark">
    <Improvements />
    {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}
  </MantineProvider>,
);
