import '@mantine/core/styles.css';
import '../home-workspace/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { ActionIcon, Button, createTheme, MantineProvider, Modal, Tabs, UnstyledButton } from '@mantine/core';
import { IconActivity, IconAlertCircle, IconChevronRight, IconCircleCheck, IconClockPause, IconLoader2, IconPlus } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';
import { FactoryDetails, type Open } from './factory';
import { RunSession } from '../home-workspace/run-session';
import { busyRuns, isPast, sampleRuns, type Run } from '../home-workspace/sample';
import logo from '../home-workspace/pi.svg';

const params = new URLSearchParams(location.search);
const state = params.get('state') ?? 'mixed';
const theme = createTheme({ primaryColor: 'dark', defaultRadius: 'md', fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif' });
const groups = [
  { name: 'Blocked', icon: IconAlertCircle }, { name: 'Ready', icon: IconCircleCheck },
  { name: 'Working', icon: IconLoader2 }, { name: 'Later', icon: IconClockPause },
] as const;
type Group = typeof groups[number]['name'];
type Session = { id: string; title: string; project: string; group: Group; time: string };
type LinkedRun = Run & { sessionId?: string };
const sessions: Session[] = [
  { id: 'notes', title: 'Review the release notes draft', project: 'pi-chat', group: 'Ready', time: 'Now' },
  { id: 'factory-38', title: sampleRuns[0].title, project: 'pi-chat', group: 'Ready', time: '7m' },
  { id: 'settings', title: 'Explore a smaller settings panel', project: 'pi-chat', group: 'Ready', time: '18m' },
  { id: 'docs', title: 'Check the onboarding docs', project: 'pi-sdk', group: 'Working', time: '2m' },
  { id: 'factory-42', title: busyRuns[0].title, project: 'pi-chat', group: 'Working', time: '4m' },
  { id: 'terminal', title: 'Terminal shortcuts', project: 'pi-chat', group: 'Later', time: '1h' },
  { id: 'palette', title: 'Explore command palette icons', project: 'pi-chat', group: 'Later', time: '1d' },
];
const fixture = state === 'factory-only' ? sessions.filter(session => session.id.startsWith('factory-'))
  : state === 'later-only' ? sessions.filter(session => session.id.startsWith('factory-') || session.id === 'terminal') : sessions;
const linkedIds: Record<string, string> = { 'PIC-38': 'factory-38', 'PIC-42': 'factory-42' };

function SessionStrip({ items, open }: { items: Session[]; open: Open }) {
  const [picked, setPicked] = useState<Group>();
  const [expanded, setExpanded] = useState(false);
  const counts = groups.map(group => ({ ...group, items: items.filter(item => item.group === group.name) })).filter(group => group.items.length);
  const current = counts.find(group => group.name === picked) ?? counts[0];
  if (!current) return null;
  const shown = expanded ? current.items : current.items.slice(0, 3);
  return <section className="sessions-strip" aria-label="Sessions" data-element="Independent sessions above Factory">
    <h2 className="section-title"><IconActivity /> Sessions</h2>
    <Tabs className="surface sessions-panel" value={current.name} onChange={value => { setPicked(groups.find(group => group.name === value)?.name); setExpanded(false); }} color="dark">
      <Tabs.List aria-label="Session status">
        {counts.map(({ name, icon: Icon, items }) => <Tabs.Tab key={name} value={name} leftSection={<Icon size={15} aria-hidden/>} rightSection={<span className="session-tab-count">{items.length}</span>}>{name}</Tabs.Tab>)}
      </Tabs.List>
      <Tabs.Panel value={current.name}>
        {shown.map(session => <UnstyledButton key={session.id} className="session-row" onClick={() => open(session.title, 'Session preview', session.project)}>
          <span className="session-copy"><strong>{session.title}</strong><small>{session.project}</small></span><time>{session.time}</time><IconChevronRight size={15} aria-hidden/>
        </UnstyledButton>)}
        {current.items.length > 3 && <Button variant="subtle" size="compact-sm" onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer' : `Show all ${current.items.length}`}</Button>}
      </Tabs.Panel>
    </Tabs>
  </section>;
}

function Home() {
  const [runs, setRuns] = useState<LinkedRun[]>(() => [sampleRuns[0], ...busyRuns, ...sampleRuns.slice(1)].map(run => ({ ...run, sessionId: linkedIds[run.id] })));
  const [sessionRun, setSessionRun] = useState<string>();
  const [dialog, setDialog] = useState<{ title: string; context: string; detail?: string }>();
  const open: Open = (title, context, detail) => setDialog({ title, context, detail });
  const currentRun = runs.find(run => run.id === sessionRun);
  const owned = new Set(runs.filter(run => !isPast(run) && run.status !== 'Queued').map(run => run.sessionId).filter(Boolean));
  return <main className="home session-strip-home">
    <header className="masthead">
      <div className="brand"><img src={logo} alt="Pi Make" width={27} height={27}/><h1>Let’s cook</h1></div>
      <ActionIcon className="create" variant="default" size={34} aria-label="New session" onClick={() => open('Start a session', 'New session preview')}><IconPlus size={19}/></ActionIcon>
    </header>
    <div className="home-sections" hidden={!!currentRun}>
      <SessionStrip items={fixture.filter(session => !owned.has(session.id))} open={open}/>
      <FactoryDetails runs={runs} open={open} openRun={run => { setSessionRun(run.id); window.scrollTo(0, 0); }}/>
    </div>
    {currentRun && <RunSession key={currentRun.id} run={currentRun} backLabel="Back to Home" onBack={() => setSessionRun(undefined)}
      onUpdate={patch => setRuns(current => current.map(run => run.id === currentRun.id ? { ...run, ...patch } : run))}/>}
    <Modal opened={!!dialog} onClose={() => setDialog(undefined)} title={dialog?.context} centered>
      <strong>{dialog?.title}</strong>{dialog?.detail && <p className="dialog-detail">{dialog.detail}</p>}
    </Modal>
  </main>;
}

if (params.get('embed') === '1') document.documentElement.dataset.mockupEmbed = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
createRoot(document.getElementById('root')!).render(<MantineProvider theme={theme}>
  <Home/>
  {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar"/>}
</MantineProvider>);
