import { Alert, Button, Group, Pagination, Paper, Select, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { IconArrowLeft } from "@tabler/icons-react";
import { useEffect, useRef, type ReactNode } from "react";
import type { Finding, Findings, FindingsFilters } from "../../../../insights-contract.js";
import type { Query } from "../../App/rpc.js";
import { ProjectSelect } from "./ProjectSelect.js";

interface Props {
  filters: FindingsFilters; query: Query<Findings>; options?: Findings["options"]; period?: string;
  onChange: (filters: FindingsFilters) => void; onBack: () => void;
  renderFinding: (finding: Finding) => ReactNode;
}

export function FindingsPage({ filters, query, options, period, onChange, onBack, renderFinding }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const { project, worktree, session, page } = filters;
  const results = query.data;
  const groups = new Map<string, { label: string; items: Finding[] }>();
  for (const item of results?.items ?? []) {
    const { id, label } = item.episode.project;
    const group = groups.get(id) ?? { label, items: [] };
    group.items.push(item);
    groups.set(id, group);
  }
  const choices = (labels: Findings["options"]["projects"] = []) => labels.map(({ id, label }) => ({ value: id, label }));
  const pages = results ? Math.min(10_000, Math.ceil(results.count / results.pageSize)) : 0;
  const offset = results ? (page - 1) * results.pageSize : 0;

  return <Stack component="section" aria-labelledby="session-insights-findings-heading" gap="sm">
    <Group><Button size="xs" variant="subtle" color="gray" leftSection={<IconArrowLeft size={14} />} onClick={onBack}>Back to overview</Button></Group>
    <div><Title order={1} size="h2" id="session-insights-findings-heading" tabIndex={-1} ref={heading}>Findings</Title>
      <Text size="sm" c="dimmed">Browse saved episode reviews by project, worktree, and session.</Text></div>
    <Paper withBorder p="md">
      <Stack gap="sm">
        <SimpleGrid cols={{ base: 1, "480px": 3 }} type="container" spacing="xs">
          <ProjectSelect project={project} projects={options?.projects ?? []}
            onChange={next => onChange({ project: next, worktree: null, session: null, page: 1 })} />
          <Select label="Worktree" size="xs" placeholder={project === null ? "Select a project first" : "All worktrees"}
            data={choices(options?.worktrees)} value={worktree} clearable disabled={project === null}
            onChange={next => onChange({ project, worktree: next, session: null, page: 1 })} />
          <Select label="Session" size="xs" placeholder={worktree === null ? "Select a worktree first" : "All sessions"}
            data={choices(options?.sessions)} value={session} clearable disabled={worktree === null}
            onChange={next => onChange({ ...filters, session: next, page: 1 })} />
        </SimpleGrid>
        {query.error && <Alert color="red" role="alert">{query.error}</Alert>}
        <Text size="xs" c="dimmed" role="status">{results?.items.length ? `Showing ${offset + 1}–${offset + results.items.length} of ${results.count} findings${period ? `, ${period}` : ""}.`
          : results ? "No findings on this page." : query.pending ? "Loading findings…" : query.error ? null : "Connect to browse findings."}</Text>
        {[...groups.entries()].map(([id, { label, items }]) => <Stack key={id} component="section" aria-label={label} gap="xs">
          <Title order={2} size="sm">{label}</Title>
          {items.map(renderFinding)}
        </Stack>)}
        {pages > 1 && <Pagination size="xs" total={pages} value={page} onChange={next => onChange({ ...filters, page: next })} />}
      </Stack>
    </Paper>
  </Stack>;
}
