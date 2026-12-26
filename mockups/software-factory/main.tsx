import '@mantine/core/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { Button, createTheme, MantineProvider, Modal, TextInput } from '@mantine/core';
import { IconGitBranch, IconLayoutSidebarRight, IconTerminal2 } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';
import { FactoryBoard, PanelBar, type Evidence } from './FactoryBoard';
import { getState } from './fixtures';

const run = getState(location.search);
const theme = createTheme({ primaryColor: 'blue', defaultRadius: 'sm', fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' });
if (import.meta.env.DEV) seedAgentationSettings();
if (new URLSearchParams(location.search).get('embed') === '1') document.body.dataset.devPreview = 'true';

function Mockup() {
  const [dialog, setDialog] = useState<Evidence | 'session' | undefined>();
  const [answer, setAnswer] = useState('');
  const [answered, setAnswered] = useState(false);
  const recent = dialog === 'ci-recent';
  const evidenceText = recent ? 'main / PM-211\nAll required checks passed.' : run?.note?.kind === 'ci' || run?.note?.kind === 'blocked' ? 'main / PM-214\nFAIL: browser tests / restore project filter' : 'main / PM-214\nLint: passed\nBuild: passed\nBrowser tests: running';
  return <div className="shell">
    <header className="workspace-header"><strong>pi-make</strong><span className="header-branch"><IconGitBranch size={14} /> main</span><IconLayoutSidebarRight className="layout-icon" size={17} aria-hidden /></header>
    <div className="workspace-body">
      <section className="chat-pane" aria-label="Pi session context">
        <div className="chat-thread"><span className="thread-label"><IconTerminal2 size={15} /> Session</span><div className="chat-message">Review the Tasks filter behavior on reopen.</div><p>I’ll check how the project filter is restored when the panel opens.</p></div>
        <div className="chat-composer">Message Pi…</div>
      </section>
      <main className="factory-pane" aria-label="Factory board">
        <PanelBar />
        <FactoryBoard run={run} openSession={() => setDialog('session')} openEvidence={setDialog} />
      </main>
    </div>
    <Modal opened={!!dialog} onClose={() => setDialog(undefined)} title={dialog === 'session' ? `${run?.ticket} session` : 'CI run'} centered>
      {dialog === 'session' ? run?.note?.kind === 'question' ? <>
        <p>{run.note.detail}</p>
        {answered ? <p role="status">Answer sent in this mockup. No live session was changed.</p> : <form onSubmit={event => { event.preventDefault(); if (answer.trim()) setAnswered(true); }}>
          <TextInput label="Your answer" value={answer} onChange={event => setAnswer(event.currentTarget.value)} />
          <Button mt="sm" type="submit" disabled={!answer.trim()}>Send answer</Button>
        </form>}
      </> : <p>{run?.title}. The live app will open the existing Pi session.</p> : <pre className="evidence">{evidenceText}</pre>}
    </Modal>
  </div>;
}

const root = createRoot(document.getElementById('root')!);
import.meta.hot?.dispose(() => root.unmount());
root.render(
  <MantineProvider theme={theme} defaultColorScheme="dark" forceColorScheme="dark">
    <Mockup />
    {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}
  </MantineProvider>,
);
