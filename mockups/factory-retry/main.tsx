import '@mantine/core/styles.css';
import '../software-factory/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { Button, MantineProvider, Modal, Text, createTheme } from '@mantine/core';
import { IconArrowBackUp, IconCheck, IconCircle, IconGitBranch, IconRobot } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';

const params = new URLSearchParams(location.search);
if (params.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
const scenario = params.get('state') ?? 'busy';
const theme = createTheme({ primaryColor: 'blue', defaultRadius: 'sm' });
const phases = ['Queued', 'Implementing', 'Merge', 'Local checks', 'Approval', 'Push', 'CI on main', 'Done'];
type Status = 'paused' | 'waiting' | 'merging' | 'checking' | 'approval' | 'changed';
const messages: Record<Status, string> = {
  paused: 'The local pipeline was busy. The candidate is saved.',
  waiting: 'Waiting for the local pipeline to become available.',
  merging: 'Main moved. Merging before running local checks.',
  checking: 'Running the full approved pipeline.',
  approval: '',
  changed: 'The worktree changed after the candidate was saved. Inspect it before retrying.',
};

function Progress({ current }: { current: number }) {
  return <div className="phase-map">
    <ol className="phase-strip" aria-label="Run progress">
      {phases.map((label, index) => <li key={label} aria-current={index === current ? 'step' : undefined} data-step={index < current ? 'done' : index === current ? 'current' : 'pending'}>
        <span className="phase-marker" aria-hidden>{index < current ? <IconCheck size={12}/> : index === current ? <IconCircle size={7} fill="currentColor"/> : <i/>}</span>
        <span>{label}</span>
      </li>)}
    </ol>
    <ul className="return-paths" aria-label="Retry paths">
      <li className="return-path local-return"><span className="return-label"><IconArrowBackUp size={12} aria-hidden/> Local checks fail<span className="return-destination"> → Implementing</span></span></li>
      <li className="return-path ci-return"><span className="return-label"><IconArrowBackUp size={12} aria-hidden/> Main CI fails<span className="return-destination"> → Implementing</span></span></li>
    </ul>
  </div>;
}

function FactoryRetry() {
  const [status, setStatus] = useState<Status>('paused');
  const [review, setReview] = useState(false);
  const active = status === 'waiting' || status === 'merging' || status === 'checking';
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setStatus(status === 'checking' ? 'approval' : 'checking'), 1700);
    return () => window.clearTimeout(timer);
  }, [status, active]);
  function retry() {
    setStatus(scenario === 'checkout-changed' ? 'changed' : scenario === 'main-moved' ? 'merging' : 'waiting');
  }
  return <main className="factory-pane retry-pane" aria-label="Factory board">
    <div className="factory-scroll">
      <header className="factory-head">
        <div><h1>Factory</h1><div className="target"><IconGitBranch size={13} aria-hidden/> Direct to <code>main</code></div></div>
        <span className="worker" data-busy={active}><i/>Worker {active ? 'active' : 'idle'}</span>
      </header>
      <section className="factory-section" aria-labelledby="run-title">
        <h2 id="run-title"><IconRobot size={16} aria-hidden/> {active ? 'Active run' : status === 'approval' ? 'Awaiting approval' : 'Needs attention'}</h2>
        <article className="run-card" data-element="Factory retry card">
          <span className="ticket">PIC-33</span>
          <h3>Migrate worktree extension to worktree plugin</h3>
          <Progress current={status === 'merging' ? 2 : status === 'approval' ? 4 : 3}/>
          {status !== 'approval' && <div className="run-note" role="status" data-tone={status === 'changed' ? 'blocked' : undefined}><p>{messages[status]}</p></div>}
          {status === 'paused' && <Button size="compact-sm" variant="light" onClick={retry} data-element="Retry local checks action">Retry local checks</Button>}
          {status === 'approval' && <Button size="compact-sm" variant="light" onClick={() => setReview(true)}>Review changes</Button>}
        </article>
      </section>
      <Modal opened={review} onClose={() => setReview(false)} title="Review before push" centered>
        <Text size="sm">Local checks passed. Nothing was pushed.</Text>
      </Modal>
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<MantineProvider theme={theme} forceColorScheme="dark">
  <FactoryRetry/>
  {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar"/>}
</MantineProvider>);
