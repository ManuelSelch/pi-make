export const phases = ['Queued', 'Implementing', 'Merge', 'Local checks', 'Push', 'CI on main', 'Done'] as const;
type Phase = 0 | 1 | 2 | 3 | 4 | 5 | 6;
type Note = { kind: 'local' | 'ci' } | { kind: 'merge' | 'question' | 'blocked'; title: string; detail: string };
export type Run = { ticket: string; title: string; phase: Phase; clock: string; status: string; note?: Note };

export const queued = [
  { ticket: 'PM-217', title: 'Validate the workspace name before saving' },
  { ticket: 'PM-219', title: 'Clarify the session archive shortcut' },
];
export const recent = [{ ticket: 'PM-211', title: 'Fix file search keyboard focus', clock: '18 min ago' }];

const fixtures: Record<string, Run | undefined> = {
  running: { ticket: 'PM-214', title: 'Preserve filters when reopening Tasks', phase: 5, clock: '1m 24s', status: 'CI on main' },
  'merge-conflict': { ticket: 'PM-214', title: 'Preserve filters when reopening Tasks', phase: 2, clock: '28s', status: 'Resolving conflicts', note: {
    kind: 'merge', title: 'Merge conflict in the Tasks filter', detail: 'Main moved while the agent was working. The agent is resolving the conflict locally; checks will run again before any push.',
  } },
  'local-retry': { ticket: 'PM-214', title: 'Preserve filters when reopening Tasks', phase: 1, clock: '43s', status: 'Implementing', note: { kind: 'local' } },
  'ci-retry': { ticket: 'PM-214', title: 'Preserve filters when reopening Tasks', phase: 1, clock: '37s', status: 'Implementing', note: { kind: 'ci' } },
  question: { ticket: 'PM-214', title: 'Preserve filters when reopening Tasks', phase: 1, clock: '4m 12s', status: 'Blocked', note: {
    kind: 'question', title: 'Agent question', detail: 'Should Tasks remember the filter per project or share it across projects?',
  } },
  blocked: { ticket: 'PM-214', title: 'Preserve filters when reopening Tasks', phase: 5, clock: '3m 08s', status: 'Needs review', note: {
    kind: 'blocked', title: 'Main CI is still red', detail: 'The browser tests still fail after two repairs. Manual review needed; no further pushes are queued.',
  } },
  idle: undefined,
};
export function getState(search: string) {
  const key = new URLSearchParams(search).get('state') ?? 'running';
  return Object.hasOwn(fixtures, key) ? fixtures[key] : fixtures.running;
}
