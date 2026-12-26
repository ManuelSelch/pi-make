import '@mantine/core/styles.css';
import '../software-factory/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { ActionIcon, Button, Group, MantineProvider, Modal, Select, Textarea, createTheme } from '@mantine/core';
import { IconArrowUpRight, IconCheck, IconCircle, IconClipboardList, IconClock, IconGitBranch, IconList, IconRobot, IconSettings, IconTerminal2 } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';

const initial = new URLSearchParams(location.search);
if (initial.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();

const phases = ['Queued', 'Implementing', 'Merge', 'Local checks', 'Approval', 'Push', 'CI on main', 'Done'] as const;
const theme = createTheme({ primaryColor: 'blue', defaultRadius: 'sm', fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' });
type ReviewStage = 'approval' | 'stale' | 'changes' | 'ci';

function Loop({ stage }: { stage: ReviewStage }) {
  const phase = stage === 'ci' ? 6 : stage === 'stale' ? 2 : stage === 'changes' ? 1 : 4;
  return <div className="phase-map" data-element="Factory loop with approval">
    <ol className="phase-strip approval-steps" aria-label="Run progress">
      {phases.map((label, index) => <li key={label} aria-current={index === phase ? 'step' : undefined} data-step={index < phase ? 'done' : index === phase ? 'current' : 'pending'}>
        <span className="phase-marker" aria-hidden="true">{index < phase ? <IconCheck size={12}/> : index === phase ? <IconCircle size={8} fill="currentColor"/> : <i/>}</span>
        <span>{label}</span>
      </li>)}
    </ol>
    <ul className="return-paths approval-retries" aria-label="Retry paths">
      <li className="return-path local-return"><span className="return-label">Local checks fail<span className="return-destination"> → Implementing</span></span></li>
      <li className="return-path ci-return"><span className="return-label">Main CI fails<span className="return-destination"> → Implementing</span></span></li>
    </ul>
  </div>;
}

function RunCard({ stage, openReview, openSession }: { stage: ReviewStage; openReview(): void; openSession(): void }) {
  return <article className="run-card" data-element="Factory approval card">
    <div className="run-head"><span className="ticket">PM-214</span><ActionIcon size="sm" variant="subtle" color="gray" aria-label="Open session" onClick={openSession}><IconArrowUpRight size={15}/></ActionIcon></div>
    <h3>Preserve filters when reopening Tasks</h3>
    <div className="stage-time"><IconClock size={13} aria-hidden/> {stage === 'approval' ? '4m 12s' : '25s'} in this state</div>
    <Loop stage={stage}/>
    {stage === 'approval' && <Button size="compact-sm" variant="light" onClick={openReview} data-element="Review changes action">Review changes</Button>}
    {stage === 'stale' && <div className="run-note"><div><strong>Approval expired</strong><p>Main moved. The Factory will merge, recheck, and request approval again.</p></div></div>}
    {stage === 'changes' && <div className="stage-time" role="status">Feedback sent to the Pi session.</div>}
  </article>;
}

function ApprovalDialog({ opened, close, approve, requestChanges }: { opened: boolean; close(): void; approve(): void; requestChanges(): void }) {
  const [feedback, setFeedback] = useState('');
  const [asking, setAsking] = useState(false);
  return <Modal opened={opened} onClose={() => { setAsking(false); setFeedback(''); close(); }} title="Review before push" size="lg" centered>
    <Group gap="xs" className="approval-meta" data-element="Candidate and target"><span className="ticket">PM-214</span><code>8a42c17</code><span>→</span><code>origin/main</code><span className="approval-pass"><IconCheck size={14}/> Local checks passed</span></Group>
    <div className="approval-patch" data-element="Candidate diff"><strong>src/tasks/filter.ts</strong><pre><span> export function reopenTasks(projectId: string) {'{'}</span>{'\n'}<del>-  return defaultFilter;</del>{'\n'}<ins>+  return storedFilters.get(projectId) ?? defaultFilter;</ins>{'\n'}<span> {'}'}</span></pre></div>
    {asking ? <form onSubmit={event => { event.preventDefault(); if (!feedback.trim()) return; setAsking(false); setFeedback(''); requestChanges(); }}>
      <Textarea label="Feedback for the agent" value={feedback} onChange={event => setFeedback(event.currentTarget.value)} autosize minRows={2}/>
      <Group justify="end" mt="md"><Button variant="default" onClick={() => setAsking(false)}>Back</Button><Button type="submit" disabled={!feedback.trim()}>Send feedback</Button></Group>
    </form> : <Group justify="end" gap="xs"><Button variant="default" onClick={() => setAsking(true)}>Request changes</Button><Button onClick={approve}>Approve push</Button></Group>}
  </Modal>;
}

function FactorySettings({ opened, close }: { opened: boolean; close(): void }) {
  const [account, setAccount] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  return <Modal opened={opened} onClose={close} title="Configure Software Factory" centered>
    <Group gap={6} className="settings-target"><IconGitBranch size={15} aria-hidden/> <strong>pi-make</strong><span>→</span><code>main</code></Group>
    <Select label="Kaneo account" placeholder="Choose the TSF account" value={account} onChange={next => { setAccount(next); setSaved(null); }} data={[{ value: 'tsf', label: 'TSF' }, { value: 'review', label: 'Preview reviewer' }]} data-element="Kaneo account setting"/>
    <Group justify="space-between" mt="md"><span role="status" className="settings-saved">{saved ? 'Account saved' : null}</span><Button disabled={!account || saved === account} onClick={() => setSaved(account)}>Save</Button></Group>
  </Modal>;
}

function Mockup() {
  const [stage, setStage] = useState<ReviewStage>(initial.get('state') === 'stale' ? 'stale' : 'approval');
  const [dialog, setDialog] = useState<'review' | 'settings' | 'session' | undefined>(initial.get('state') === 'settings' ? 'settings' : undefined);
  const idle = stage === 'approval';
  function endReview(next: ReviewStage) { setStage(next); setDialog(undefined); }
  return <div className="shell">
    <header className="workspace-header"><strong>pi-make</strong><span className="header-branch"><IconGitBranch size={14}/> main</span><ActionIcon className="layout-icon" variant="subtle" color="gray" aria-label="Configure Software Factory" data-element="Factory plugin settings gear" onClick={() => setDialog('settings')}><IconSettings size={17}/></ActionIcon></header>
    <div className="workspace-body">
      <section className="chat-pane" aria-label="Pi session context">
        <div className="chat-thread"><span className="thread-label"><IconTerminal2 size={15}/> Session</span><div className="chat-message">Preserve the selected filter when the Tasks panel is reopened.</div><p>The local merge and checks are complete.</p></div>
        <div className="chat-composer">Message Pi…</div>
      </section>
      <main className="factory-pane" aria-label="Factory board">
        <div className="panel-bar" aria-label="Workspace views"><span><IconList size={15}/> Files</span><span><IconClipboardList size={15}/> Tasks</span><strong aria-current="page"><IconRobot size={15}/> Factory</strong></div>
        <div className="factory-scroll">
          <header className="factory-head"><div><h1>Factory</h1><div className="target"><IconGitBranch size={13} aria-hidden/> Direct to <code>main</code></div></div><span className="worker" data-busy={!idle}><i/>Worker {idle ? 'idle' : 'active'}</span></header>
          <section className="factory-section" aria-labelledby="run-title"><h2 id="run-title"><IconRobot size={16}/> {idle ? 'Needs attention' : 'Active run'}</h2><RunCard stage={stage} openReview={() => setDialog('review')} openSession={() => setDialog('session')}/></section>
          <section className="factory-section" aria-labelledby="queue-title"><h2 id="queue-title"><IconList size={16}/> Queue <span className="count">1</span></h2><div className="task-list"><div className="task-row"><span className="ticket">PM-217</span><span>Validate the workspace name before saving</span></div></div></section>
        </div>
      </main>
    </div>
    <ApprovalDialog opened={dialog === 'review'} close={() => setDialog(undefined)} approve={() => endReview('ci')} requestChanges={() => endReview('changes')}/>
    <FactorySettings opened={dialog === 'settings'} close={() => setDialog(undefined)}/>
    <Modal opened={dialog === 'session'} title="PM-214 session" onClose={() => setDialog(undefined)} centered><p>Preserve filters when reopening Tasks.</p></Modal>
  </div>;
}

const root = createRoot(document.getElementById('root')!);
import.meta.hot?.dispose(() => root.unmount());
root.render(<MantineProvider theme={theme} defaultColorScheme="dark" forceColorScheme="dark"><Mockup/>{import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar"/>}</MantineProvider>);
