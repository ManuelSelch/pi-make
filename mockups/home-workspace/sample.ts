export const groups = ['Ready', 'Working', 'Later'] as const;
export type Group = typeof groups[number];
export type Session = { id: string; title: string; project: string; time: string; group: Group };
export const stations = { implement: 'Implement', merge: 'Sync branch', checks: 'Local checks', agent: 'Agent review', approval: 'Approval', ci: 'Push / CI', done: 'Done' } as const;
export type Station = keyof typeof stations;
export type Run = { id: string; title: string; repo: string; stage: Station; status: 'Needs review' | 'Question' | 'Checks blocked' | 'In progress' | 'Queued' | 'Cancelled' | 'Done'; note?: string; returnedFrom?: 'merge' | 'checks' | 'agent' | 'approval' | 'ci' };

const session = (id: string, title: string, group: Group, time: string): Session => ({ id, title, group, time, project: 'pi-chat' });
export const sessions = [
  session('s1', 'fix/factory-retry', 'Ready', 'Now'),
  session('s2', 'Approve a Factory Run once and avoid redundant local checks', 'Ready', '7m'),
  session('s3', 'Home layout exploration', 'Working', '2m'),
  session('s4', 'Edit remote server', 'Later', '1h'),
  session('s5', 'Factory home layout', 'Later', '2h'),
  session('s6', 'Migrate worktree extension to worktree plugin', 'Later', '3h'),
  session('s7', 'Clean up session labels', 'Later', '1d'),
];

export const repo = 'manuelselch/pi-make';
export const otherRepo = 'manuelselch/pi-sdk';
export const summaryStations = ['implement', 'merge', 'checks', 'approval', 'ci'] as const;
export const isPast = (run: Run) => run.status === 'Cancelled' || run.status === 'Done';
export const isAttention = (run: Run) => run.status === 'Needs review' || run.status === 'Checks blocked' || run.status === 'Question';
export const stageLabel = (run: Run) => run.status === 'Queued' ? 'Queued' : stations[run.stage];
const run = (id: string, title: string, stage: Station, status: Run['status'], extra: Partial<Run> = {}): Run => ({ id: `PIC-${id}`, title, stage, status, repo, ...extra });
export const sampleRuns = [
  run('38', sessions[1].title, 'implement', 'Needs review'),
  run('35', 'Edit remote server', 'implement', 'Cancelled'),
  run('34', 'Factory home layout', 'implement', 'Cancelled'),
  run('33', 'Migrate worktree extension to worktree plugin', 'ci', 'Cancelled', { note: 'Push reached main. Remote CI was not stopped.' }),
];
export const busyRuns = [
  run('42', 'Keep session focus after sidebar changes', 'checks', 'Checks blocked'),
  run('41', 'Add a typed project command', 'ci', 'In progress', { repo: otherRepo }),
  run('40', 'Restore the project filter', 'implement', 'Question', { returnedFrom: 'ci' }),
  run('37', 'Preserve keyboard focus on reopen', 'approval', 'Needs review'),
  run('36', 'Adjust repository labels', 'implement', 'In progress', { returnedFrom: 'merge' }),
  run('43', 'Simplify workspace search', 'merge', 'In progress'),
  run('32', 'Update plugin quickstart', 'done', 'Done'),
  run('39', 'Document plugin lifecycle events', 'implement', 'Queued', { repo: otherRepo }),
];
export const agentRun = run('44', 'Review the sidebar keyboard controls', 'agent', 'In progress');
