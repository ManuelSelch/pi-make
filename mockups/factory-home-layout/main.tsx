import '@mantine/core/styles.css';
import '../factory-home/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { ActionIcon, Button, createTheme, MantineProvider, Modal, Select, Tabs, Text, UnstyledButton } from '@mantine/core';
import { IconActivity, IconAlertCircle, IconArchive, IconArrowUpRight, IconChevronDown, IconCircleCheck, IconClockPause, IconFileCheck, IconFolder, IconLayoutSidebar, IconLoader2, IconPlus, IconRefresh, IconRobot } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';
import logo from '../factory-home/pi.svg';

const params = new URLSearchParams(location.search);
const concept = params.get('concept');
const compact = concept === 'compact';
const stacked = concept === 'sections';
const empty = params.get('state') === 'empty';
const repos = ['pi-chat', 'pi-sdk', 'studio-pilot'];
const allRepos = 'All repositories';
const allStatus = 'All statuses';
const columns = ['Implementing', 'Local checks', 'Approval', 'CI on main', 'Done'];
const groups = [
  { name: 'Blocked', icon: IconAlertCircle }, { name: 'Ready', icon: IconCircleCheck },
  { name: 'Working', icon: IconLoader2 }, { name: 'Later', icon: IconClockPause },
] as const;
type Session = { id: string; project: string; title: string; group: typeof groups[number]['name']; time: string };
const sessions: Session[] = [
  { id: '1', project: 'pi-chat', title: 'Restore the project filter', group: 'Blocked', time: '5m' },
  { id: '2', project: 'pi-sdk', title: 'Document plugin lifecycle events', group: 'Ready', time: '18m' },
  { id: '3', project: 'studio-pilot', title: 'Update the workspace settings checks', group: 'Working', time: '2m' },
  { id: '4', project: 'pi-chat', title: 'Tidy session shortcuts', group: 'Later', time: '1h' },
];
const statuses = ['Needs attention', 'In progress', 'Queued', 'Recently done'] as const;
type Run = { id: string; repo: string; title: string; group: typeof statuses[number]; step: number; issue?: 'review' | 'retry' | 'question' };
const initialRuns: Run[] = [
  { id: 'PIC-41', repo: 'pi-chat', title: 'Restore the project filter', group: 'Needs attention', step: 2, issue: 'review' },
  { id: 'SDK-42', repo: 'pi-sdk', title: 'Document plugin lifecycle events', group: 'Needs attention', step: 0, issue: 'question' },
  { id: 'SP-28', repo: 'studio-pilot', title: 'Update the workspace settings checks', group: 'Needs attention', step: 1, issue: 'retry' },
  { id: 'PIC-43', repo: 'pi-chat', title: 'Keep session focus after sidebar changes', group: 'In progress', step: 1 },
  { id: 'SDK-45', repo: 'pi-sdk', title: 'Add a typed project command', group: 'Queued', step: 0 },
  { id: 'SP-24', repo: 'studio-pilot', title: 'Fix workspace sorting', group: 'Recently done', step: 4 },
];
const compactRuns: Run[] = [
  ...initialRuns.map(run => run.id === 'SDK-42' ? { ...run, title: 'Review the settings mockup and design' } : run),
  { id: 'PIC-44', repo: 'pi-chat', title: 'Keep keyboard focus on reopen', group: 'In progress', step: 3 },
];
const handoffs = {
  review: { label: 'Review code', icon: IconFileCheck },
  question: { label: 'Open agent discussion', icon: IconArrowUpRight },
  retry: { label: 'Retry local checks', icon: IconRefresh },
};
type ShowNotice = (title: string, detail: string) => void;

function SessionActivity({ show }: { show: ShowNotice }) {
  const [rows, setRows] = useState(empty ? [] : sessions);
  const [expanded, setExpanded] = useState({ Working: false, Later: false });
  if (!rows.length) return <Text size="sm" c="dimmed">No session activity.</Text>;
  return <div className="inbox" data-element="Session activity">{groups.map(({ name, icon: Icon }) => {
    const matching = rows.filter(row => row.group === name);
    if (!matching.length) return null;
    const collapsible = name === 'Working' || name === 'Later';
    const heading = <><Icon size={16}/><span>{name}</span><small>{matching.length}</small></>;
    return <section className="inbox-group" aria-label={name} data-status={name} key={name}>
      <h3>{collapsible ? <UnstyledButton className="inbox-heading" aria-expanded={expanded[name]} onClick={() => setExpanded(current => ({ ...current, [name]: !current[name] }))}>{heading}<IconChevronDown className="chevron" size={14}/></UnstyledButton> : <span className="inbox-heading">{heading}</span>}</h3>
      {(!collapsible || expanded[name]) && matching.map(row => <div className="session-row" key={row.id}>
        <UnstyledButton className="session-open" aria-label={`${name === 'Later' ? 'Resume' : 'Open'} ${row.title}`} onClick={() => show(row.title, `${row.project}: ${name === 'Later' ? 'resume' : 'open'} session simulated.`)}>
          <span className="session-dot" aria-hidden="true"/><span><strong>{row.project}</strong><span className="session-title">{row.title}</span></span>
        </UnstyledButton>
        <div className="session-tools">
          {name === 'Ready' && <ActionIcon size={28} color="gray" variant="subtle" aria-label={`Move ${row.title} to Later`} onClick={() => { setRows(items => items.map(item => item === row ? { ...item, group: 'Later' } : item)); setExpanded(current => ({ ...current, Later: true })); }}><IconClockPause size={15}/></ActionIcon>}
          {(name === 'Ready' || name === 'Later') && <ActionIcon size={28} color="gray" variant="subtle" aria-label={`Archive ${row.title}`} onClick={() => setRows(items => items.filter(item => item !== row))}><IconArchive size={15}/></ActionIcon>}
          <small>{row.time}</small>
        </div>
      </div>)}
    </section>;
  })}</div>;
}

function RunLabel({ run }: { run: Run }) {
  return <div className="run-copy"><strong>{run.title}</strong><div className="run-meta"><span>{run.repo}</span><code>{run.id}</code></div></div>;
}

function Workflow({ runs, onAction }: { runs: Run[]; onAction: (run: Run) => void }) {
  return <section className="graph graph-scroll" aria-label="Active run graph" data-element="Factory workflow graph" tabIndex={0}>
    <div className="graph-grid">
      <div className="graph-head" aria-hidden="true"><span>Workflow</span>{columns.map(column => <span key={column}>{column}</span>)}</div>
      {runs.map(run => {
        const Icon = run.issue === 'review' ? IconFileCheck : run.issue === 'retry' ? IconRefresh : IconArrowUpRight;
        const label = run.issue === 'review' ? 'Review changes' : run.issue === 'retry' ? 'Retry local checks' : run.issue === 'question' ? 'Open session to answer' : 'Open session';
        return <article className="graph-lane" aria-label={`${run.repo} ${run.id}`} key={run.id}>
          <div className="lane-copy"><RunLabel run={run}/>
            {run.issue === 'question' && <Text size="xs" c="dimmed">Question</Text>}
            {run.issue === 'retry' && <Text size="xs" c="dimmed">Checks failed</Text>}
            <ActionIcon className="lane-action" color={run.issue === 'review' ? 'blue' : run.issue === 'retry' ? 'orange' : 'gray'} variant="subtle" aria-label={`${label}: ${run.id}`} onClick={() => onAction(run)}><Icon size={17}/></ActionIcon>
          </div>
          <div className="lane-progress"><ol className="lane-track" aria-label={`${run.id} progress`}>
            {columns.map((column, index) => {
              const waiting = index === run.step && run.group === 'Needs attention';
              return <li key={column} aria-current={index === run.step ? 'step' : undefined} data-step={index < run.step ? 'passed' : waiting ? 'waiting' : index === run.step ? 'active' : 'pending'}><span className="node-dot" aria-hidden="true">{index < run.step ? '✓' : waiting ? '!' : ''}</span><span className="sr-only">{column}{waiting ? ' (waiting)' : ''}</span></li>;
            })}
          </ol></div>
        </article>;
      })}
    </div>
  </section>;
}

function FactorySummary({ runs, expanded, onToggle, onAction }: { runs: Run[]; expanded: boolean; onToggle: () => void; onAction: (run: Run) => void }) {
  const needsYou = runs.filter(run => run.issue);
  const active = runs.filter(run => run.group === 'In progress' || run.group === 'Needs attention');
  const stages = [
    { name: 'Build', fullName: 'Implementing' }, { name: 'Checks', fullName: 'Local checks' },
    { name: 'Review', fullName: 'Approval' }, { name: 'Main CI', fullName: 'CI on main' },
  ];
  return <section className="compact-factory" aria-labelledby="factory-heading" data-element="Compact Factory overview">
    <h2 id="factory-heading" className="view-heading"><IconRobot size={16}/> Factory</h2>
    <div className="view-content factory-summary">
      {!!runs.length && <>
        <ol className="factory-stages" aria-label="Active runs by stage" data-element="Active Factory stage counts">
          {stages.map(({ name, fullName }, step) => {
            const atStage = active.filter(run => run.step === step);
            const needsAttention = atStage.some(run => run.issue);
            return <li key={name} data-stage={needsAttention ? 'waiting' : atStage.length ? 'active' : 'idle'} aria-label={`${fullName}: ${atStage.length} active, ${atStage.filter(run => run.issue).length} need attention`}><span className="stage-count">{atStage.length}</span><span>{name}</span></li>;
          })}
        </ol>
        {needsYou.length ? <section className="handoff" aria-labelledby="handoff-heading" data-element="Human handoffs">
          <h3 id="handoff-heading">Needs you <small>{needsYou.length}</small></h3>
          <ul>{needsYou.slice(0, 3).map(run => {
            if (!run.issue) return null;
            const { label, icon: Icon } = handoffs[run.issue];
            return <li key={run.id}><UnstyledButton className="handoff-action" aria-label={`${label}: ${run.title} (${run.id})`} onClick={() => onAction(run)}>
              <Icon size={16} aria-hidden="true"/><span className="handoff-copy"><strong>{run.title}</strong><small>{label} / {run.repo}</small></span><IconChevronDown className="handoff-chevron" size={14} aria-hidden="true"/>
            </UnstyledButton></li>;
          })}</ul>
        </section> : <Text size="sm" c="dimmed">Nothing needs your attention.</Text>}
      </>}
      {!runs.length && <Text size="sm" c="dimmed">No Factory runs yet.</Text>}
      <Button className="workflow-toggle" size="compact-sm" variant="subtle" color="gray" leftSection={<IconChevronDown size={14}/>} aria-expanded={expanded} aria-controls="factory-workflow" onClick={onToggle}>
        {expanded ? 'Hide full workflow' : 'Show full workflow'}{!expanded && needsYou.length > 3 ? ` (${needsYou.length - 3} more need you)` : ''}
      </Button>
    </div>
  </section>;
}

function FactoryStatus({ show }: { show: ShowNotice }) {
  const [repo, setRepo] = useState(allRepos);
  const [status, setStatus] = useState(allStatus);
  const [runs, setRuns] = useState(empty ? [] : compact ? compactRuns : initialRuns);
  const [expanded, setExpanded] = useState(false);
  const visible = runs.filter(run => (repo === allRepos || run.repo === repo) && (status === allStatus || run.group === status));
  const active = statuses.slice(0, 2).flatMap(group => visible.filter(run => run.group === group));
  function onAction(run: Run) {
    if (run.issue === 'retry') {
      setRuns(items => items.map(item => item === run ? { ...item, group: 'In progress', issue: undefined } : item));
      show(run.title, `${run.repo} / ${run.id}: local checks queued in this preview.`);
      return;
    }
    show(run.issue === 'review' ? 'Review changes' : run.issue === 'question' && compact ? 'Agent discussion' : 'Factory session', `${run.repo} / ${run.id}: ${run.title}. ${run.issue === 'review' ? 'Review opened' : 'Session opened'} in this preview.`);
  }
  const details = <div className="factory-content" data-element="Factory status">
    <div className="filters" data-element="Factory filters">
      <Select aria-label="Repository" data={[allRepos, ...repos]} value={repo} onChange={value => setRepo(value ?? allRepos)} allowDeselect={false}/>
      <Select aria-label="Status" data={[allStatus, ...statuses]} value={status} onChange={value => setStatus(value ?? allStatus)} allowDeselect={false}/>
    </div>
    {!visible.length && <Text size="sm" c="dimmed">{runs.length ? 'No runs match these filters.' : 'No Factory runs yet.'}</Text>}
    {!!active.length && <Workflow runs={active} onAction={onAction}/>}
    {statuses.slice(2).map(group => {
      const entries = visible.filter(run => run.group === group);
      if (!entries.length) return null;
      return <section className="run-group" aria-label={group} key={group}><h3>{group}</h3><div className="run-list">{entries.map(run => <div className="run-row" key={run.id}><RunLabel run={run}/>{group === 'Recently done' && <ActionIcon className="run-action" variant="subtle" color="gray" aria-label={`Open GitHub CI run: ${run.id}`} onClick={() => show('GitHub CI run', `${run.repo} / ${run.id}: CI link simulated.`)}><IconArrowUpRight size={17}/></ActionIcon>}</div>)}</div></section>;
    })}
  </div>;
  if (!compact) return details;
  return <>
    <FactorySummary runs={runs} expanded={expanded} onToggle={() => setExpanded(value => !value)} onAction={onAction}/>
    <section className="workflow-details" id="factory-workflow" aria-labelledby="workflow-heading" hidden={!expanded}>
      <h2 id="workflow-heading" className="view-heading">Factory workflow</h2>
      <div className="view-content">{details}</div>
    </section>
  </>;
}

function HomeLayoutMockup() {
  const [sidebar, setSidebar] = useState(() => matchMedia('(min-width: 760px)').matches);
  const [notice, setNotice] = useState<{ title: string; detail: string }>();
  const show: ShowNotice = (title, detail) => setNotice({ title, detail });
  const activity = <SessionActivity show={show}/>;
  const factory = <FactoryStatus show={show}/>;
  return <div className="window">
    <header className="toolbar"><ActionIcon variant="subtle" color="gray" aria-label="Toggle projects sidebar" aria-expanded={sidebar} onClick={() => setSidebar(current => !current)}><IconLayoutSidebar size={17}/></ActionIcon><span>Home</span><ActionIcon className="new-session" variant="subtle" color="gray" aria-label="New session" onClick={() => show('New session', 'Project selection simulated.')}><IconPlus size={17}/></ActionIcon></header>
    <div className="workspace">
      {sidebar && <aside className="projects" aria-label="Projects"><h2>Projects</h2>{repos.map(name => <span key={name}><IconFolder size={15}/>{name}</span>)}</aside>}
      <main className="home-main">
        <header className="masthead"><img src={logo} alt="Pi Make" width="58" height="58"/><h1>Let’s cook</h1></header>
        {compact ? <div className="home-views home-compact">
          <div className="compact-grid">
            <section aria-labelledby="activity-heading"><h2 id="activity-heading" className="view-heading"><IconActivity size={16}/> Activity</h2><div className="view-content">{activity}</div></section>
            {factory}
          </div>
        </div> : stacked ? <div className="home-views home-sections">
          <section aria-labelledby="activity-heading"><h2 id="activity-heading" className="view-heading"><IconActivity size={16}/> Activity</h2><div className="view-content">{activity}</div></section>
          <section aria-labelledby="factory-heading"><h2 id="factory-heading" className="view-heading"><IconRobot size={16}/> Factory</h2><div className="view-content">{factory}</div></section>
        </div> : <Tabs defaultValue="activity" className="home-views">
          <Tabs.List aria-label="Home views"><Tabs.Tab value="activity" leftSection={<IconActivity size={16}/>}>Activity</Tabs.Tab><Tabs.Tab value="factory" leftSection={<IconRobot size={16}/>}>Factory</Tabs.Tab></Tabs.List>
          <Tabs.Panel value="activity" className="view-content">{activity}</Tabs.Panel>
          <Tabs.Panel value="factory" className="view-content">{factory}</Tabs.Panel>
        </Tabs>}
      </main>
    </div>
    <Modal opened={!!notice} onClose={() => setNotice(undefined)} title={notice?.title} centered><Text size="sm">{notice?.detail}</Text><Button variant="default" mt="md" onClick={() => setNotice(undefined)}>Close</Button></Modal>
  </div>;
}

const theme = createTheme({ fontFamily: 'system-ui, -apple-system, sans-serif', primaryColor: 'blue', defaultRadius: 'sm' });
if (params.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
const root = createRoot(document.getElementById('root')!);
import.meta.hot?.dispose(() => root.unmount());
root.render(<MantineProvider theme={theme} forceColorScheme="dark"><HomeLayoutMockup/>{import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar"/>}</MantineProvider>);
