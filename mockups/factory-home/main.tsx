import '@mantine/core/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { ActionIcon, Badge, Button, createTheme, MantineProvider, Modal, Select, Tabs, Text, Textarea } from '@mantine/core';
import { IconActivity, IconArrowUpRight, IconFileCheck, IconFolder, IconGitBranch, IconLayoutSidebar, IconRefresh, IconRobot } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';
import logo from './pi.svg';

const params = new URLSearchParams(location.search);
const graph = params.get('concept') !== 'cards';
const stages = ['Implementing', 'Local checks', 'Approval', 'CI on main', 'Done'];
const repositories = ['pi-chat', 'pi-sdk', 'studio-pilot'];
const groups = ['Needs attention', 'In progress', 'Queued', 'Recently done'] as const;
type Run = { repo: string; ticket: string; title: string; group: typeof groups[number]; status: string; action?: 'review' | 'question' | 'retry' | 'session'; returnedFrom?: number; };
const initial: Run[] = [
  { repo: 'pi-chat', ticket: 'PM-214', title: 'Restore the project filter on reopen', group: 'Needs attention', status: 'Awaiting approval', action: 'review' },
  { repo: 'pi-sdk', ticket: 'SDK-42', title: 'Document plugin lifecycle events', group: 'Needs attention', status: 'Question', action: 'question' },
  { repo: 'studio-pilot', ticket: 'SP-28', title: 'Update the workspace settings checks', group: 'Needs attention', status: 'Local checks failed', action: 'retry' },
  { repo: 'pi-chat', ticket: 'PM-219', title: 'Keep session focus after sidebar changes', group: 'In progress', status: 'Implementing', action: 'session' },
  { repo: 'studio-pilot', ticket: 'SP-31', title: 'Fix workspace sorting', group: 'In progress', status: 'Fixing CI failure', action: 'session', returnedFrom: 3 },
  { repo: 'pi-sdk', ticket: 'SDK-45', title: 'Add a typed project command', group: 'Queued', status: 'Waiting' },
  { repo: 'studio-pilot', ticket: 'SP-25', title: 'Keep preview settings on restart', group: 'Recently done', status: 'Passed', action: 'session' },
];
const actions = { review: 'Review changes', question: 'Open session to answer', retry: 'Retry local checks', session: 'Open session' };
const theme = createTheme({ fontFamily: 'system-ui, sans-serif', defaultRadius: 'md' });

function RunRow({ run, onAction }: { run: Run; onAction: (run: Run) => void }) {
  return <article className="run-row" data-element="Factory run">
    <div className="run-copy"><strong>{run.title}</strong><div className="run-meta"><span><IconGitBranch size={13} />{run.repo}</span><code>{run.ticket}</code></div></div>
    <Badge variant="light" color={run.action === 'review' ? 'blue' : run.group === 'Needs attention' ? 'orange' : run.group === 'Recently done' ? 'green' : 'gray'}>{run.status}</Badge>
    <div className="run-action">{run.action === 'review' || run.action === 'retry'
      ? <Button size="compact-sm" variant="light" onClick={() => onAction(run)}>{actions[run.action]}</Button>
      : run.action && <ActionIcon color="gray" variant="subtle" aria-label={`${actions[run.action]}: ${run.ticket}`} onClick={() => onAction(run)}><IconArrowUpRight size={17} /></ActionIcon>}</div>
  </article>;
}

function LaneReturn({ from, current, status }: { from: number; current: number; status: string }) {
  const start = 10 + current * 20;
  const end = 10 + from * 20;
  return <div className="lane-return" data-element="Run-specific branch" aria-label={`${stages[from]} returned to ${stages[current]}: ${status}`}>
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
      <path d={`M${end} 0 Q${end} 16 ${end - 3} 16 H${start + 3} Q${start} 16 ${start} 3`} />
    </svg>
    <span style={{ left: `${(start + end) / 2}%` }}>{status}</span>
  </div>;
}

function RunGraph({ runs, onAction }: { runs: Run[]; onAction: (run: Run) => void }) {
  const active = [...runs.filter(run => run.group === 'Needs attention'), ...runs.filter(run => run.group === 'In progress')];
  if (!active.length) return null;
  return <section className="graph" aria-label="Active run graph" data-element="Factory workflow graph">
    <div className="graph-scroll"><div className="graph-grid">
      <div className="graph-head"><span>Workflow</span>{stages.map(stage => <span key={stage}>{stage}</span>)}</div>
      {active.map(run => {
        const current = run.action === 'review' ? 2 : run.status === 'CI on main' ? 3 : run.action === 'retry' || run.status === 'Local checks' ? 1 : 0;
        const waiting = run.group === 'Needs attention';
        return <div className="graph-lane" key={`${run.repo}/${run.ticket}`} data-element="Task lane">
          <div className="lane-copy">
            <div className="run-copy"><strong>{run.title}</strong><div className="run-meta"><span><IconGitBranch size={13} />{run.repo}</span><code>{run.ticket}</code></div></div>
            {waiting && run.action !== 'review' && <Text size="xs" c="dimmed">{run.action === 'retry' ? 'Checks failed' : 'Question'}</Text>}
            {run.action && <ActionIcon className="lane-action" color={run.action === 'review' ? 'blue' : run.action === 'retry' ? 'orange' : 'gray'} variant="subtle" aria-label={`${actions[run.action]}: ${run.ticket}`} onClick={() => onAction(run)}>
              {run.action === 'review' ? <IconFileCheck size={17} /> : run.action === 'retry' ? <IconRefresh size={17} /> : <IconArrowUpRight size={17} />}
            </ActionIcon>}
          </div>
          <div className="lane-progress" data-return={run.returnedFrom !== undefined}>
            <ol className="lane-track" aria-label={`${run.ticket} progress`}>
              {stages.map((stage, index) => <li key={stage} aria-current={index === current ? 'step' : undefined} data-step={index === run.returnedFrom ? 'returned' : index < current ? 'passed' : index === current ? waiting ? 'waiting' : 'active' : 'pending'}>
                <span className="node-dot" aria-hidden="true">{index < current ? '✓' : index === run.returnedFrom || (index === current && waiting) ? '!' : ''}</span>
                <span className="sr-only">{stage}{index === current ? `: ${run.status}` : ''}</span>
              </li>)}
            </ol>
            {run.returnedFrom !== undefined && <LaneReturn from={run.returnedFrom} current={current} status={run.status} />}
          </div>
        </div>;
      })}
    </div></div>
  </section>;
}

function HomeMockup() {
  const [sidebar, setSidebar] = useState(() => !matchMedia('(max-width: 700px)').matches);
  const [repo, setRepo] = useState('All repositories');
  const [status, setStatus] = useState('All statuses');
  const [runs, setRuns] = useState(params.get('state') === 'idle' ? [] : initial);
  const [selected, setSelected] = useState<Run>();
  const [feedback, setFeedback] = useState('');
  const [notice, setNotice] = useState('');
  const unavailable = params.get('state') === 'unavailable' ? 'pi-sdk' : undefined;
  const visible = runs.filter(run => run.repo !== unavailable && (repo === 'All repositories' || run.repo === repo) && (status === 'All statuses' || run.group === status));
  function update(run: Run, next: string, message: string, returnedFrom?: number) {
    setRuns(items => items.map(item => item === run ? { ...item, group: 'In progress', status: next, action: 'session', returnedFrom } : item));
    setNotice(`${run.repo} / ${run.ticket}: ${message}`);
    setSelected(undefined);
  }
  function handleAction(run: Run) {
    if (run.action === 'retry') return update(run, 'Local checks', 'Local checks queued in this preview.');
    setFeedback('');
    setSelected(run);
  }
  return <div className="window">
    <header className="toolbar"><ActionIcon color="gray" variant="subtle" aria-label="Toggle projects sidebar" aria-expanded={sidebar} onClick={() => setSidebar(!sidebar)}><IconLayoutSidebar size={17} /></ActionIcon><span>Home</span></header>
    <div className="workspace">
      {sidebar && <aside className="projects" aria-label="Projects"><h2>Projects</h2>{repositories.map(name => <span key={name}><IconFolder size={15} />{name}</span>)}</aside>}
      <main>
        <header className="masthead"><img src={logo} alt="Pi Make" width="58" height="58" /><h1>Let’s cook</h1></header>
        <Tabs defaultValue="factory" className="home-tabs">
          <Tabs.List><Tabs.Tab value="activity" leftSection={<IconActivity size={16} />}>Activity</Tabs.Tab><Tabs.Tab value="factory" leftSection={<IconRobot size={16} />}>Factory</Tabs.Tab></Tabs.List>
          <Tabs.Panel value="activity" pt="md"><Text c="dimmed" size="sm">No session activity.</Text></Tabs.Panel>
          <Tabs.Panel value="factory" pt="md" data-element="Factory on Home">
            <div className="filters" data-element="Factory filters">
              <Select aria-label="Repository" data={['All repositories', ...repositories]} value={repo} onChange={value => setRepo(value ?? 'All repositories')} allowDeselect={false} />
              <Select aria-label="Status" data={['All statuses', ...groups]} value={status} onChange={value => setStatus(value ?? 'All statuses')} allowDeselect={false} />
            </div>
            {notice && <Text role="status" c="dimmed" size="sm" mt="sm">{notice}</Text>}
            {unavailable && (repo === 'All repositories' || repo === unavailable) && <Text role="status" c="orange" size="sm" mt="sm">{unavailable} is unavailable.</Text>}
            {!visible.length && repo !== unavailable && <Text c="dimmed" size="sm" mt="lg">{runs.length ? 'No runs match these filters.' : 'No Factory runs yet.'}</Text>}
            {graph && <RunGraph runs={visible} onAction={handleAction} />}
            {groups.filter(group => !graph || group === 'Queued' || group === 'Recently done').map(group => {
              const rows = visible.filter(run => run.group === group);
              if (!rows.length) return null;
              return <section className="run-group" key={group} aria-label={group}><h2>{group}<span>{rows.length}</span></h2><div className="run-list">{rows.map(run => <RunRow key={`${run.repo}/${run.ticket}`} run={run} onAction={handleAction} />)}</div></section>;
            })}
          </Tabs.Panel>
        </Tabs>
      </main>
    </div>
    <Modal opened={!!selected} onClose={() => setSelected(undefined)} title={selected?.action === 'review' ? 'Review changes' : 'Factory session'} centered>
      {selected && <div className="dialog">
        <Text fw={600}>{selected.title}</Text><Text size="sm" c="dimmed">{selected.repo} / {selected.ticket}</Text>
        {selected.action === 'review' && <><Text size="sm">Target: <code>{selected.repo}/main</code><br />Base: <code>e0c30bf</code><br />Candidate: <code>945a2be</code></Text><pre className="patch">{'- setProjectFilter(null);\n+ restoreProjectFilter();'}</pre><Textarea label="Feedback" value={feedback} onChange={event => setFeedback(event.currentTarget.value)} /><div className="dialog-actions"><Button variant="default" disabled={!feedback.trim()} onClick={() => update(selected, 'Changes requested', 'Feedback recorded in this preview.', 2)}>Request changes</Button><Button onClick={() => update(selected, 'CI on main', 'Approval simulated; nothing was pushed.')}>Approve push</Button></div></>}
        {selected.action === 'question' && <><Text size="sm">Should these lifecycle events be public?</Text><Textarea label="Your answer" value={feedback} onChange={event => setFeedback(event.currentTarget.value)} /><Button disabled={!feedback.trim()} onClick={() => update(selected, 'Implementing', 'Answer recorded in this preview.')}>Send answer</Button></>}
      </div>}
    </Modal>
  </div>;
}

if (params.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
const root = createRoot(document.getElementById('root')!);
import.meta.hot?.dispose(() => root.unmount());
root.render(<MantineProvider theme={theme} forceColorScheme="dark"><HomeMockup />{import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}</MantineProvider>);
