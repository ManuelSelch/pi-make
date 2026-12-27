import '@mantine/core/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { ActionIcon, Badge, Button, createTheme, Group, MantineProvider, Menu, Modal, Paper, Select, Stack, Text, Title } from '@mantine/core';
import { IconArrowUpRight, IconBan, IconDots, IconFileCheck, IconGitBranch, IconHistory, IconPlayerPlay, IconRobot, IconTrash } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';

const params = new URLSearchParams(location.search);
const repositoryPanel = params.get('concept') === 'repository';
const stages = ['Implementing', 'Local checks', 'Approval', 'CI on main', 'Done'];
const filters = ['All statuses', 'Needs attention', 'In progress', 'Queued', 'Run history'];
const theme = createTheme({ fontFamily: 'system-ui, sans-serif', defaultRadius: 'md' });

type State = 'checking' | 'implementing' | 'waiting' | 'pushing' | 'cancelling' | 'queued' | 'cancelled' | 'done';
type Run = { id: string; ticket: string; title: string; repo: string; state: State; published?: boolean };
type Action = 'cancel' | 'remove' | 'restart' | 'session' | 'review';
const initial: Run[] = [
  { id: '1', ticket: 'PIC-41', title: 'Restore the project filter on reopen', repo: 'pi-chat', state: params.get('state') === 'push' ? 'pushing' : 'checking' },
  { id: '2', ticket: 'PIC-42', title: 'Keep session focus after sidebar changes', repo: 'pi-chat', state: 'waiting' },
  { id: '3', ticket: 'SDK-18', title: 'Document plugin lifecycle events', repo: 'pi-sdk', state: 'implementing' },
  { id: '4', ticket: 'PIC-43', title: 'Show pinned worktrees first', repo: 'pi-chat', state: 'queued' },
  { id: '5', ticket: 'PIC-39', title: 'Keep preview settings on restart', repo: 'pi-chat', state: 'done' },
];
const labels: Record<State, string> = {
  checking: 'Local checks', implementing: 'Implementing', waiting: 'Awaiting approval', pushing: 'Push in progress',
  cancelling: 'Confirming push outcome…', queued: 'Queued', cancelled: 'Cancelled', done: 'Done',
};
const dialogTitles: Record<Action, string> = {
  cancel: 'Cancel run?', remove: 'Remove from history?', restart: 'Restart run?', session: 'Factory session', review: 'Review changes',
};
const terminal = (run: Run) => run.state === 'cancelled' || run.state === 'done';

function RunLabel({ run }: { run: Run }) {
  return <div className="sf-home-task preview-run-copy"><strong>{run.title}</strong><div><IconGitBranch size={13} aria-hidden />{run.repo}<code>{run.ticket}</code></div></div>;
}

function RunActions({ run, choose, canRestart = false }: { run: Run; choose: (action: Action, run: Run) => void; canRestart?: boolean }) {
  if (run.state === 'queued') return null;
  return <Group gap={2} wrap="nowrap" className="preview-row-actions">
    {run.state === 'waiting' && <ActionIcon variant="subtle" aria-label={`Review changes: ${run.ticket}`} onClick={() => choose('review', run)}><IconFileCheck size={17} /></ActionIcon>}
    <ActionIcon variant="subtle" color="gray" aria-label={`Open session: ${run.ticket}`} onClick={() => choose('session', run)}><IconArrowUpRight size={17} /></ActionIcon>
    {run.state !== 'cancelling' && <Menu position="bottom-end" withinPortal>
      <Menu.Target><ActionIcon variant="subtle" color="gray" aria-label={`Run actions: ${run.ticket}`} data-element="Run actions menu"><IconDots size={18} /></ActionIcon></Menu.Target>
      <Menu.Dropdown>
        {!terminal(run) && <Menu.Item color="red" leftSection={<IconBan size={15} />} onClick={() => choose('cancel', run)}>Cancel run</Menu.Item>}
        {canRestart && <Menu.Item leftSection={<IconPlayerPlay size={15} />} onClick={() => choose('restart', run)}>Restart run</Menu.Item>}
        {terminal(run) && <Menu.Item color="red" leftSection={<IconTrash size={15} />} onClick={() => choose('remove', run)}>Remove from history</Menu.Item>}
      </Menu.Dropdown>
    </Menu>}
  </Group>;
}

function Progress({ run, showLabels }: { run: Run; showLabels?: boolean }) {
  const current = run.state === 'checking' ? 1 : run.state === 'implementing' ? 0 : run.state === 'waiting' ? 2 : 3;
  return <ol className="sf-home-track" aria-label={`Run progress: ${labels[run.state]}`}>
    {stages.map((stage, index) => {
      const state = index < current ? 'passed' : index > current ? 'pending' : run.state === 'waiting' || run.state === 'cancelling' ? 'waiting' : 'working';
      return <li key={stage} data-state={state} aria-current={index === current ? 'step' : undefined}>
        <span className="sf-home-dot" aria-hidden>{state === 'passed' ? '✓' : state === 'waiting' ? '!' : ''}</span>
        <Text component="span" size="xs" className={showLabels ? undefined : 'sf-home-sr'}>{stage}</Text>
      </li>;
    })}
  </ol>;
}

function RunList({ label, runs, choose, canRestart }: { label: string; runs: Run[]; choose: (action: Action, run: Run) => void; canRestart?: (run: Run) => boolean }) {
  if (!runs.length) return null;
  return <section aria-label={label} data-element={label}>
    <Group gap={6} mb="xs">{label === 'Run history' && <IconHistory size={16} aria-hidden />}<Title order={3} size="sm">{label}</Title></Group>
    <div className="sf-home-panel">{runs.map(run => <div key={run.id} className="sf-home-list-row" data-element={`${labels[run.state]} run`}>
      <RunLabel run={run} />
      {terminal(run) && <Group gap={6} className="preview-history-status" wrap="wrap">
        <Badge variant="light" color={run.state === 'done' ? 'teal' : 'gray'}>{labels[run.state]}</Badge>
        {run.published && <Text size="xs" c="dimmed">Push reached main. Remote CI was not stopped.</Text>}
      </Group>}
      <RunActions run={run} choose={choose} canRestart={canRestart?.(run)} />
    </div>)}</div>
  </section>;
}

function FactoryMockup() {
  const [runs, setRuns] = useState(initial);
  const [selected, select] = useState<{ run: Run; action: Action }>();
  const [repo, setRepo] = useState('All repositories');
  const [filter, setFilter] = useState(filters[0]);
  const choose = (action: Action, run: Run) => select({ action, run });
  const visible = runs.filter(run => repositoryPanel ? run.repo === 'pi-chat' : repo === 'All repositories' || run.repo === repo);
  const active = visible.filter(run => !terminal(run) && run.state !== 'queued' && run.state !== 'waiting');
  const waiting = visible.filter(run => run.state === 'waiting');
  const matches = (group: string) => repositoryPanel || filter === group || filter === filters[0];
  const lanes = [...(matches('Needs attention') ? waiting : []), ...(matches('In progress') ? active : [])];
  const queued = matches('Queued') ? visible.filter(run => run.state === 'queued') : [];
  const history = matches('Run history') ? visible.filter(terminal) : [];

  function confirm() {
    if (!selected) return;
    const { run, action } = selected;
    select(undefined);
    function update(state: State, published = false) {
      setRuns(items => items.map(item => item.id === run.id ? { ...item, state, published } : item));
    }
    if (action === 'remove') setRuns(items => items.filter(item => item.id !== run.id));
    if (action === 'restart') {
      setRuns(items => [{ ...run, id: `${run.id}-restart`, state: 'queued', published: false }, ...items]);
    }
    if (action === 'cancel' && run.state !== 'pushing') update('cancelled');
    if (action === 'cancel' && run.state === 'pushing') {
      update('cancelling');
      window.setTimeout(() => update('cancelled', true), 1800);
    }
  }

  return <>
    {!repositoryPanel && <header className="preview-header"><Text size="sm">Home</Text></header>}
    <main className={repositoryPanel ? 'preview-repo' : 'preview-home'} aria-label="Factory runs">
      <Stack gap="lg">
        <Group align="start" justify="space-between">
          <Stack gap={4}><Group gap={6}><IconRobot size={18} aria-hidden /><Title order={1} size="h3">Factory</Title></Group>
          {repositoryPanel && <Text size="xs" c="dimmed"><IconGitBranch size={13} aria-hidden /> Direct to <code>main</code></Text>}</Stack>
          {repositoryPanel && <Badge variant="outline" color="gray" tt="none">Worker {active.length ? 'active' : 'idle'}</Badge>}
        </Group>
        {!repositoryPanel && <Group gap="xs">
          <Select aria-label="Repository" data={['All repositories', 'pi-chat', 'pi-sdk']} value={repo} onChange={value => setRepo(value ?? 'All repositories')} allowDeselect={false} />
          <Select aria-label="Status" data={filters} value={filter} onChange={value => setFilter(value ?? filters[0])} allowDeselect={false} />
        </Group>}
        {!repositoryPanel && !!lanes.length && <section className="sf-home-panel sf-home-scroll" aria-label="Active run graph">
          <div className="sf-home-grid">
            <div className="sf-home-head" aria-hidden><strong>Workflow</strong>{stages.map(stage => <span key={stage}>{stage}</span>)}</div>
            {lanes.map(run => <article className="sf-home-lane" key={run.id} data-element="Run lane">
              <div className="sf-home-lane-label"><RunLabel run={run}/><Text size="xs" c="dimmed" role="status">{labels[run.state]}</Text><div className="sf-home-actions"><RunActions run={run} choose={choose} /></div></div>
              <div className="sf-home-progress"><Progress run={run}/></div>
            </article>)}
          </div>
        </section>}
        {repositoryPanel && [{ title: 'Active run', runs: active }, { title: 'Needs attention', runs: waiting }].map(group => (group.runs.length > 0 || group.title === 'Active run') && <section key={group.title} aria-label={group.title}>
          <Title order={3} size="sm" mb="xs">{group.title}</Title>
          <Stack gap="xs">{group.runs.length === 0 && <Paper p="sm" withBorder><Text size="sm" c="dimmed">No active run</Text></Paper>}
            {group.runs.map(run => <Paper p="sm" withBorder className="preview-card" key={run.id} data-element="Run card">
              <Group justify="space-between" wrap="nowrap"><RunLabel run={run}/><RunActions run={run} choose={choose}/></Group>
              <Text size="xs" c="dimmed" mt={4} mb="sm" role="status">{labels[run.state]}</Text>
              <div className="preview-steps"><Progress run={run} showLabels/></div>
            </Paper>)}
          </Stack>
        </section>)}
        <RunList label="Queued" runs={queued} choose={choose}/>
        <RunList label="Run history" runs={history} choose={choose} canRestart={run => run.state === 'cancelled' && !runs.some(item => item.ticket === run.ticket && !terminal(item))}/>
        {!repositoryPanel && !lanes.length && !queued.length && !history.length && <Text size="sm" c="dimmed">No runs match these filters.</Text>}
      </Stack>
    </main>
    <Modal opened={!!selected} onClose={() => select(undefined)} title={selected && dialogTitles[selected.action]} centered>
      {selected && <Stack gap="sm" data-element={`${selected.action} dialog`}>
        <RunLabel run={selected.run}/>
        {selected.action === 'cancel' && <Text size="sm">Factory will stop work on this run. Other runs are unaffected. The session, branch and worktree are kept.{selected.run.state === 'pushing' ? ' Factory will check what reached the remote. Published commits and remote CI are not affected.' : ''}</Text>}
        {selected.action === 'remove' && <Text size="sm">Only this history entry will be removed. The Kaneo task, session, branch and worktree are kept.</Text>}
        {selected.action === 'restart' && <Text size="sm">Queue a new run for this task. The cancelled run and its session and worktree are kept.</Text>}
        {selected.action === 'session' && <Text size="sm" c="dimmed">Session navigation is simulated in this preview.</Text>}
        {selected.action === 'review' && <Text size="sm" c="dimmed">This run is waiting for approval. Approval itself is not part of this preview.</Text>}
        <Group justify="flex-end">
          <Button size="compact-sm" variant="default" onClick={() => select(undefined)}>{selected.action === 'session' || selected.action === 'review' ? 'Close' : 'Keep run'}</Button>
          {(selected.action === 'cancel' || selected.action === 'remove' || selected.action === 'restart') &&
            <Button size="compact-sm" color={selected.action === 'restart' ? undefined : 'red'} onClick={confirm}>{selected.action === 'cancel' ? 'Cancel run' : selected.action === 'remove' ? 'Remove from history' : 'Restart run'}</Button>}
        </Group>
      </Stack>}
    </Modal>
  </>;
}

if (params.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
const root = createRoot(document.getElementById('root')!);
import.meta.hot?.dispose(() => root.unmount());
root.render(<MantineProvider theme={theme} forceColorScheme="dark"><FactoryMockup />{import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}</MantineProvider>);
