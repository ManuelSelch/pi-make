export const projects = [
  { id: 'pi-make', label: 'Pi Make' },
  { id: 'studio-pilot', label: 'StudioPilot' },
  { id: 'field-notes', label: 'Field Notes' },
] as const;

type Project = typeof projects[number]['id'];
export type Scope = 'all' | Project;
export const scopes: { value: Scope; label: string }[] = [
  { value: 'all', label: 'All projects' }, ...projects.map(({ id, label }) => ({ value: id, label })),
];
export const projectLabel = (id: Scope) => scopes.find(scope => scope.value === id)!.label;

export const periods = {
  current: { label: 'Apr 1–30', start: '2026-04-01', end: '2026-04-30' },
  previous: { label: 'Mar 2–31', start: '2026-03-02', end: '2026-03-31' },
  today: { label: 'May 1', date: '2026-05-01' },
};

export const agentActions = ['Proposed a plan', 'Handed off a change', 'Reported a check'] as const;
export const nextReplies = ['Accepted / continued', 'Asked a question', 'Requested a change', 'Reported a problem'] as const;
const activity = {
  'pi-make': {
    current: [4,6,5,3,2,0,1,7,5,6,8,2,0,2,8,7,5,9,2,1,0,7,6,9,8,4,0,3,8,7],
    previous: [2,0,1,4,3,5,4,4,0,0,5,3,6,4,5,0,1,3,4,5,3,2,0,1,5,7,4,4,1,0],
    today: 3, replies: [[13, 9, 5, 1], [10, 5, 16, 5], [6, 3, 2, 8]],
  },
  'studio-pilot': {
    current: [2,3,4,2,0,0,1,3,4,2,5,0,0,2,3,4,2,6,1,0,0,4,5,2,3,1,0,1,4,3],
    previous: [2,0,0,3,3,5,3,2,1,0,3,4,4,3,4,0,0,2,6,3,4,3,1,0,4,3,3,5,0,0],
    today: 2, replies: [[7, 4, 3, 0], [8, 3, 7, 2], [4, 2, 1, 4]],
  },
  'field-notes': {
    current: [0,1,2,1,0,0,1,1,2,0,1,0,0,1,1,3,1,2,0,0,0,1,1,3,2,0,0,1,1,2],
    previous: [0,0,0,1,1,2,1,0,0,0,1,2,1,1,0,0,0,1,1,2,1,0,0,0,1,2,0,1,0,0],
    today: 0, replies: [[3, 2, 2, 0], [2, 1, 3, 1], [1, 1, 0, 1]],
  },
};

export const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const inScope = (scope: Scope, project: Project) => scope === 'all' || scope === project;

export function activityFor(scope: Scope) {
  const rows = projects.filter(({ id }) => inScope(scope, id)).map(({ id }) => activity[id]);
  const daily = (window: 'current' | 'previous') => Array.from({ length: 30 }, (_, day) => sum(rows.map(row => row[window][day]!)));
  const current = daily('current');
  const previous = daily('previous');
  const total = sum(current);
  const replyRows = agentActions.map((action, i) => ({
    action, counts: nextReplies.map((_, j) => sum(rows.map(row => row.replies[i]![j]!))),
  }));
  return {
    current, previous, total, previousTotal: sum(previous), today: sum(rows.map(row => row.today)),
    replyRows, matchedReplies: sum(replyRows.map(row => sum(row.counts))),
  };
}

export type Episode = {
  id: string;
  project: Project;
  worktree: string;
  session: string;
  date: string;
  title: string;
  excerpt: readonly [request: string, followUp: string];
  finding?: { kind: 'Missed requirement' | 'New refinement'; summary: string; pattern?: 'Local-only boundaries' | 'Wrong audience or scope' };
};

const episodes: Episode[] = [
  { id: 'preview', project: 'pi-make', worktree: 'preview-lifecycle', session: 'Preview setup', date: 'Apr 12', title: 'Preview setup',
    excerpt: ['Use the saved preview output. Do not start a server.', 'The preview server is running; please stop it.'],
    finding: { kind: 'Missed requirement', summary: 'A preview server was started despite the local-only instruction.', pattern: 'Local-only boundaries' } },
  { id: 'review', project: 'studio-pilot', worktree: 'report-revision', session: 'Cost report', date: 'Apr 17', title: 'Report review',
    excerpt: ['Review the report locally. Do not upload it.', 'Please remove the upload. I only wanted local review.'],
    finding: { kind: 'Missed requirement', summary: 'The local report was uploaded after uploads were ruled out.', pattern: 'Local-only boundaries' } },
  { id: 'filters', project: 'pi-make', worktree: 'project-filters', session: 'Filter drawer', date: 'Apr 21', title: 'Filter drawer',
    excerpt: ['Add a project picker to the filter drawer.', 'This works. Could it remember the last project next time?'],
    finding: { kind: 'New refinement', summary: 'Remembering the last project was requested after the picker worked.' } },
  { id: 'outline', project: 'field-notes', worktree: 'main', session: 'Notebook layout', date: 'Apr 24', title: 'Notebook outline',
    excerpt: ['Add a heading for field observations.', 'Looks good, thanks.'] },
  { id: 'fixtures', project: 'pi-make', worktree: 'project-filters', session: 'Fixture review', date: 'Apr 27', title: 'Fixture review',
    excerpt: ['Use the checked-in fixtures only. Do not call the remote index.', 'The remote index was queried. Can you redo this with just the fixtures?'],
    finding: { kind: 'Missed requirement', summary: 'The remote index was queried despite the fixture-only instruction.', pattern: 'Local-only boundaries' } },
  { id: 'exports', project: 'studio-pilot', worktree: 'report-revision', session: 'CSV export', date: 'Apr 29', title: 'CSV export',
    excerpt: ['Add CSV export to the completed runs list.', 'The export works. Could the filename include the project name?'],
    finding: { kind: 'New refinement', summary: 'The project name in the CSV filename is a new request, not a counted miss.' } },
  { id: 'sections', project: 'field-notes', worktree: 'main', session: 'Notebook layout', date: 'Apr 30', title: 'Journal sections',
    excerpt: ['Move the summary above the timeline.', 'The order is right now. Thanks.'] },
  { id: 'pdf', project: 'studio-pilot', worktree: 'report-revision', session: 'Cost report', date: 'Apr 19', title: 'PDF export',
    excerpt: ['Export the existing cost table.', 'Could the PDF put variable costs on their own page?'],
    finding: { kind: 'New refinement', summary: 'The separate PDF page was requested after the first export.' } },
  { id: 'rates', project: 'studio-pilot', worktree: 'permissions', session: 'Rate visibility', date: 'Apr 23', title: 'Role permissions',
    excerpt: ['Keep rates visible to studio leads.', 'Studio leads still cannot see rates.'],
    finding: { kind: 'Missed requirement', summary: 'The studio lead role was left out of the visibility rule.', pattern: 'Wrong audience or scope' } },
  { id: 'notes', project: 'field-notes', worktree: 'export-notes', session: 'Archive export', date: 'Apr 26', title: 'Archive export',
    excerpt: ['Keep archived entries out of the export.', 'Archived entries still appear in the export.'],
    finding: { kind: 'Missed requirement', summary: 'Archived entries were included after being ruled out.', pattern: 'Wrong audience or scope' } },
  { id: 'heading', project: 'field-notes', worktree: 'main', session: 'Notebook layout', date: 'Apr 28', title: 'Journal heading',
    excerpt: ['Add a heading above each field note.', 'Can the heading include the location as well?'],
    finding: { kind: 'New refinement', summary: 'Adding locations to headings was a new request.' } },
];

export const initiallySaved: readonly string[] = ['preview', 'review', 'filters', 'outline', 'pdf', 'rates', 'notes', 'heading'];

export function episodesFor(scope: Scope, savedIds: readonly string[]) {
  const scoped = episodes.filter(episode => inScope(scope, episode.project));
  const saved = scoped.filter(episode => savedIds.includes(episode.id));
  const pending = scoped.filter(episode => !savedIds.includes(episode.id));
  return { eligible: scoped.length, saved, pending, repeated: saved.filter(episode => episode.finding?.pattern === 'Local-only boundaries') };
}

export function reviewSummary(saved: readonly Episode[]) {
  const groups = projects.map(({ id, label }) => ({ label, episodes: saved.filter(episode => episode.project === id) })).filter(row => row.episodes.length);
  const outcomes = groups.map(({ label, episodes }) => ({ label, counts: [
    episodes.filter(episode => episode.finding?.kind === 'Missed requirement').length,
    episodes.filter(episode => episode.finding?.kind === 'New refinement').length,
    episodes.filter(episode => !episode.finding).length,
  ] }));
  const byPattern = new Map<string, Episode[]>();
  for (const episode of saved) {
    const pattern = episode.finding?.kind === 'Missed requirement' && episode.finding.pattern;
    if (pattern) byPattern.set(pattern, [...(byPattern.get(pattern) ?? []), episode]);
  }
  const patterns = [...byPattern].filter(([, episodes]) => episodes.length >= 2).map(([label, episodes]) => ({
    label, count: episodes.length, worktrees: new Set(episodes.map(episode => `${episode.project}/${episode.worktree}`)).size,
  })).sort((a, b) => b.count - a.count);
  return { outcomes, patterns };
}

export type FindingFilters = { project: Scope; worktree?: string; session?: string };

export function findingsFor(savedIds: readonly string[], { project, worktree, session }: FindingFilters) {
  return episodesFor(project, savedIds).saved.filter(episode => episode.finding &&
    (!worktree || episode.worktree === worktree) && (!session || episode.session === session))
    .sort((a, b) => Number(b.date.slice(4)) - Number(a.date.slice(4)));
}

export const pretendDestination = 'Review Sandbox (review.example.invalid)';
