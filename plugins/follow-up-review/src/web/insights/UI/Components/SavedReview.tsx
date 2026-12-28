import { Alert, Button, Group, Paper, Progress, Stack, Text, Title } from "@mantine/core";
import { outcomeLabels, type ReviewJob, type ReviewOverview } from "../../../../insights-contract.js";
import type { Query } from "../../App/rpc.js";
import { Breakdown } from "./Breakdown.js";

function JobProgress({ job }: { job: ReviewJob }) {
  if (job.status === "interrupted") return <Alert color="orange" role="status">Review interrupted. Saved results are kept. Any new review needs fresh approval.</Alert>;
  if (job.status === "complete") return <Text size="xs" role="status">Review complete: {job.completed}/{job.total} completed{job.failed ? `, ${job.failed} failed` : ""}.</Text>;
  const processed = Math.min(job.total, job.completed + job.failed);
  return <Stack gap={4} role="status">
    <Text size="xs" fw={600}>Reviewing episodes: {processed}/{job.total} processed{job.failed ? `, ${job.failed} failed` : ""}</Text>
    <Text size="xs" c="dimmed">Saved findings stay visible.</Text>
    <Progress size="xs" value={job.total ? processed / job.total * 100 : 0} aria-label="Episodes processed" />
  </Stack>;
}

function SavedCharts({ data }: { data: ReviewOverview }) {
  return <>
    {data.outcomes.length > 0 && <Stack gap="xs" component="section" aria-label="Reviewed episode outcomes">
      <div><Title order={3} size="sm">What the reviews found</Title>
        <Text size="xs" c="dimmed">Selected episodes only, not a project failure rate.</Text></div>
      <Breakdown rows={data.outcomes.map(row => ({ label: row.project.label, counts: row.counts }))} labels={outcomeLabels} mode="count" unit="reviewed" />
    </Stack>}
    <Stack gap="xs" component="section" aria-label="Recurring Jev labels">
      <Title order={3} size="sm">Recurring Jev labels</Title>
      {data.patterns.map(pattern => <Stack key={pattern.label} gap={3}>
        <Group justify="space-between" gap="xs">
          <Text size="xs" fw={600}>{pattern.label}</Text>
          <Text size="xs" c="dimmed">{pattern.count} {pattern.count === 1 ? "episode" : "episodes"} / {pattern.worktrees} {pattern.worktrees === 1 ? "worktree" : "worktrees"}</Text>
        </Group>
        <Progress size="xs" color="orange" value={data.reviewed ? pattern.count / data.reviewed * 100 : 0}
          aria-label={`${pattern.label}: ${pattern.count} of ${data.reviewed} reviewed episodes`} />
      </Stack>)}
      <Text size="xs" c="dimmed">{data.patterns.length ? `Labels across ${data.reviewed} reviewed episodes. These are not verified causes or recommendations.` : "No Jev correction label has repeated in this scope yet."}</Text>
    </Stack>
  </>;
}

interface Props {
  query: Query<ReviewOverview>; scope: string; period?: string; connected: boolean; job?: ReviewJob | null;
  preparing: boolean; locked: boolean; seekingStatus: boolean; uncertain: boolean; error?: string;
  onReview: () => void; onBrowse: () => void;
}

export function SavedReview({ query, scope, period, connected, job, preparing, locked, seekingStatus, uncertain, error, onReview, onBrowse }: Props) {
  const data = query.data;
  const pending = data ? Math.max(0, data.eligible - data.reviewed) : 0;
  return <Paper component="section" withBorder p="md" aria-label="Episode review" className="min-w-0">
    <Stack gap="md">
      <div><Title order={2} size="h4">Episode review</Title><Text size="xs" c="dimmed">{scope}{period ? `, ${period}` : ""}</Text></div>
      {data && <Group gap="xl" aria-label="Saved episode coverage">
        <div><Text size="xl" fw={700}>{data.reviewed}/{data.eligible}</Text><Text size="xs" c="dimmed">eligible episodes reviewed</Text></div>
        <div><Text size="xl" fw={700}>{pending}</Text><Text size="xs" c="dimmed">new</Text></div>
      </Group>}
      <Stack gap="xs">
        <Button size="xs" fullWidth loading={preparing} disabled={!connected || !data?.available || !!query.error || job?.status === "running" || locked || seekingStatus}
          onClick={onReview}>{data && !pending ? "Check reusable reviews" : "Review new episodes"}</Button>
        {!connected && <Text size="xs" c="dimmed" role="status">{job?.status === "running" || seekingStatus ? "Waiting to reconnect for review status…" : "Connect to check episode review status."}</Text>}
        {connected && query.pending && <Text size="xs" c="dimmed" role="status">Loading saved episode reviews…</Text>}
        {query.error && <Alert color="orange" role="alert">{query.error}</Alert>}
        {data && (!data.available || data.message) && <Alert color="gray" title={!data.available ? "Episode review unavailable" : undefined}>{data.message ?? "New reviews are unavailable. Saved findings are still available."}</Alert>}
        {error && <Alert color="red" role="alert">{error}</Alert>}
        {seekingStatus && connected && !job && <Text size="xs" role="status">Checking review status…</Text>}
        {uncertain && <Alert color="orange" role="status">Approval was not confirmed. No new job was reported by the host. A new review requires fresh approval.</Alert>}
        {job && <JobProgress job={job} />}
      </Stack>
      {data && <>
        <SavedCharts data={data} />
        {data.findings > 0 ? <Button size="xs" variant="default" onClick={onBrowse}>Browse findings ({data.findings})</Button>
          : <Text size="xs" c="dimmed">No findings in the {data.reviewed} reviewed {data.reviewed === 1 ? "episode" : "episodes"}.</Text>}
      </>}
    </Stack>
  </Paper>;
}
