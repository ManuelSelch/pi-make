import '@mantine/core/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { ActionIcon, Button, createTheme, MantineProvider, Modal, UnstyledButton } from '@mantine/core';
import { IconActivity, IconArrowUpRight, IconChevronDown, IconChevronRight, IconCircleCheck, IconClockPause, IconFileCheck, IconLoader2, IconPlus, IconRobot } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';
import { agentRun, busyRuns, groups, isAttention, isPast, sampleRuns, sessions, stations, summaryStations, type Group, type Run, type Session } from './sample';
import { FactoryDetails, type Open, type OpenRun } from './factory-map';
import { RunSession } from './run-session';
import logo from './pi.svg';

const params = new URLSearchParams(location.search);
const concept = params.get('concept') ?? 'overview';
const state = params.get('state') ?? 'review';
const showAgent = params.get('agent') !== '0';
const theme = createTheme({ primaryColor: 'dark', defaultRadius: 'md', fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif' });
const groupIcons = { Ready: IconCircleCheck, Working: IconLoader2, Later: IconClockPause };

function SessionActivity({ open }: { open: Open }) {
  const [expanded, setExpanded] = useState<Group[]>(['Ready']);
  const data = state === 'empty' ? [] : sessions;
  return <section className="activity" aria-label="Activity" data-element="Session activity inbox">
    <h2 className="section-title"><IconActivity /> Activity</h2>
    <div className="surface activity-list">
      {!data.length && <p className="empty">No session activity.</p>}
      {!!data.length && groups.map(group => {
        const Icon = groupIcons[group];
        const items = data.filter(session => session.group === group);
        const visible = expanded.includes(group);
        return <div className="activity-group" key={group}>
          <UnstyledButton className="group-toggle" aria-expanded={visible} aria-controls={`group-${group}`} onClick={() => setExpanded(current => visible ? current.filter(item => item !== group) : [...current, group])}>
            <Icon className={`group-icon ${group.toLowerCase()}`} size={17} aria-hidden />
            <span>{group}</span><span className="count">{items.length}</span><IconChevronDown className="disclosure" data-open={visible} size={15} aria-hidden />
          </UnstyledButton>
          <div id={`group-${group}`} hidden={!visible}>{items.map(session => <SessionRow key={session.id} session={session} open={open} />)}</div>
        </div>;
      })}
    </div>
  </section>;
}

function SessionRow({ session, open }: { session: Session; open: Open }) {
  return <UnstyledButton className="session-row" onClick={() => open(session.title, 'Session preview', session.project)}>
    <span className="session-copy"><strong>{session.title}</strong><small>{session.project}</small></span><time>{session.time}</time><IconChevronRight size={15} aria-hidden />
  </UnstyledButton>;
}

function Attention({ runs, openRun }: { runs: Run[]; openRun: OpenRun }) {
  const items = runs.filter(isAttention);
  if (!items.length) return null;
  return <section className="attention" aria-label="Needs you" data-element="Factory handoff">
    <h2><IconFileCheck size={18} aria-hidden /> Needs you <span>{items.length}</span></h2>
    {items.map(run => <div key={run.id} className="attention-row">
      <div className="attention-copy"><strong>{run.title}</strong><small><span>{run.id}</span><span>{run.repo}</span><span>{run.status}</span></small></div>
      <Button size="compact-sm" variant="default" className="review-button" rightSection={<IconArrowUpRight size={14} />} onClick={() => openRun(run)}>Open session</Button>
    </div>)}
  </section>;
}

function FactorySummary({ runs, onShow }: { runs: Run[]; onShow: () => void }) {
  const active = runs.filter(run => !isPast(run) && run.status !== 'Queued');
  const queued = runs.filter(run => run.status === 'Queued').length;
  const history = runs.filter(isPast).length;
  return <section className="factory-summary" data-element="Factory summary">
    <h2 className="section-title"><IconRobot /> Factory</h2>
    <div className="surface summary-body">
      <div className="summary-caption"><strong>{active.length} {active.length === 1 ? 'active run' : 'active runs'}</strong>{queued > 0 && <span>{queued} queued</span>}</div>
      {active.length > 0 && <dl className="stages-summary">{[...summaryStations.slice(0, 3), ...(showAgent ? ['agent' as const] : []), ...summaryStations.slice(3)].map(station => {
        const count = active.filter(run => run.stage === station).length;
        return <div key={station} data-active={count > 0}><dt>{stations[station]}</dt><dd>{count}</dd></div>;
      })}</dl>}
      <UnstyledButton className="summary-link" onClick={onShow}><span>Open Factory</span>{history > 0 && <small>{history} past runs</small>}<IconChevronRight size={16} aria-hidden /></UnstyledButton>
    </div>
  </section>;
}

function Home() {
  const [runs, setRuns] = useState<Run[]>(state === 'empty' ? [] : state === 'busy' ? [sampleRuns[0], ...busyRuns, ...(showAgent ? [agentRun] : []), ...sampleRuns.slice(1)] : sampleRuns);
  const [showFactory, setShowFactory] = useState(false);
  const [currentId, setCurrentId] = useState<string>();
  const [dialog, setDialog] = useState<{ title: string; context: string; detail?: string }>();
  const open: Open = (title, context, detail) => setDialog({ title, context, detail });
  const openRun: OpenRun = run => { setCurrentId(run.id); window.scrollTo(0, 0); };
  const currentRun = runs.find(run => run.id === currentId);
  return <main className="home" data-concept={concept}>
    <header className="masthead" data-element="Home header">
      <div className="brand"><img src={logo} alt="Pi Make" width={27} height={27} /><h1>Let’s cook</h1></div>
      <ActionIcon className="create" variant="default" size={34} aria-label="New session" onClick={() => open('Start a session', 'New session preview')}><IconPlus size={19} /></ActionIcon>
    </header>
    <div hidden={!!currentRun}>
      {concept === 'factory' ? <div className="desk-grid">
        <FactoryDetails runs={runs} open={open} openRun={openRun} showAgent={showAgent} />
        <SessionActivity open={open} />
      </div> : <>
        <div hidden={showFactory}>
          <Attention runs={runs} openRun={openRun} />
          <div className="overview-grid">
            <SessionActivity open={open} />
            <FactorySummary runs={runs} onShow={() => setShowFactory(true)} />
          </div>
        </div>
        {showFactory && <FactoryDetails runs={runs} open={open} openRun={openRun} showAgent={showAgent} onClose={() => setShowFactory(false)} />}
      </>}
    </div>
    {currentRun && <RunSession key={currentRun.id} run={currentRun} backLabel={showFactory || concept === 'factory' ? 'Back to Factory' : 'Back to Home'} onBack={() => setCurrentId(undefined)}
      onUpdate={patch => setRuns(current => current.map(run => run.id === currentRun.id ? { ...run, ...patch } : run))} />}
    <Modal opened={!!dialog} onClose={() => setDialog(undefined)} title={dialog?.context} centered>
      <strong>{dialog?.title}</strong>{dialog?.detail && <p className="dialog-detail">{dialog.detail}</p>}
    </Modal>
  </main>;
}

if (params.get('embed') === '1') document.documentElement.dataset.mockupEmbed = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
createRoot(document.getElementById('root')!).render(<MantineProvider theme={theme}>
  <Home />
  {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}
</MantineProvider>);
