import '@mantine/core/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { Button, createTheme, MantineProvider, Modal, Select, Tabs } from '@mantine/core';
import { IconActivity, IconChartBar, IconGitBranch } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';
import { LocalActivity } from './activity';
import { episodesFor, initiallySaved, projectLabel, scopes, type Scope } from './fixtures';
import { Consent, FindingsPage, SavedReview, type ReviewBatch, type ReviewJob } from './review';

const params = new URLSearchParams(location.search);
const unavailable = params.get('state') === 'unavailable';
if (params.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();

const theme = createTheme({
  primaryColor: 'blue', defaultRadius: 'sm',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  headings: { fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
});

function WorktreeReview() {
  const [scanned, setScanned] = useState(false);
  return <section className="classic" aria-label="Current worktree" data-element="Classic worktree review action">
    <p className="path"><IconGitBranch size={15} aria-hidden="true" /> pi-make / draft-filter-view</p>
    <p className="muted">Scan the current worktree for follow-ups.</p>
    <Button size="xs" variant="default" onClick={() => setScanned(true)}>Scan worktree</Button>
    {scanned && <p className="muted note" role="status">2 sample candidates found locally. This route is shown for context only.</p>}
  </section>;
}

function PromptTrendsMockup() {
  const [scope, setScope] = useState<Scope>('all');
  const [worktreeReview, setWorktreeReview] = useState(false);
  const [browseFindings, setBrowseFindings] = useState(false);
  const [savedIds, setSavedIds] = useState(initiallySaved);
  const [batch, setBatch] = useState<ReviewBatch | null>(null);
  const [job, setJob] = useState<ReviewJob | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const coverage = episodesFor(scope, savedIds);

  useEffect(() => {
    if (!job) return;
    const timer = window.setTimeout(() => {
      if (job.step < job.pending.length) {
        setJob({ ...job, step: job.step + 1 });
        return;
      }
      setSavedIds(ids => [...ids, ...job.pending.map(episode => episode.id)]);
      setNotice(`${job.pending.length} ${job.pending.length === 1 ? 'review' : 'reviews'} completed for ${projectLabel(job.scope)}.`);
      setJob(null);
    }, job.step < job.pending.length ? 1600 : 2600);
    return () => window.clearTimeout(timer);
  }, [job]);

  function openConsent() {
    setBatch({ scope, pending: coverage.pending, reused: coverage.saved.length });
  }

  function approve(approved: ReviewBatch) {
    setBatch(null);
    setNotice(null);
    setJob({ ...approved, step: 0 });
  }

  return <main className="workspace">
    <header className="app-header">
      <div className="frame app-title"><strong>Pi Make</strong><span>Mock data</span></div>
    </header>
    <Tabs defaultValue="insights" className="workspace-tabs" keepMounted={false}>
      <div className="workspace-tab-strip"><div className="frame">
        <Tabs.List aria-label="Pi Make panel tabs">
          <Tabs.Tab value="activity" leftSection={<IconActivity size={15} aria-hidden="true" />}>Activity</Tabs.Tab>
          <Tabs.Tab value="insights" leftSection={<IconChartBar size={15} aria-hidden="true" />}>Session Insights</Tabs.Tab>
        </Tabs.List>
      </div></div>
      <Tabs.Panel value="insights">
        {browseFindings ? <FindingsPage scope={scope} savedIds={savedIds} onBack={() => setBrowseFindings(false)} /> :
        <div className="frame content">
          <div className="dashboard-header" data-element="Dashboard heading and project filter">
            <div className="dashboard-title">
              <h1 className="page-title">Session Insights</h1>
              <p className="muted note">Compare activity and review follow-ups.</p>
            </div>
            <div className="dashboard-controls">
              <Select size="xs" label="Project" value={scope} data={scopes} allowDeselect={false}
                onChange={value => {
                  const next = scopes.find(item => item.value === value);
                  if (next) setScope(next.value);
                }} />
              <Button size="xs" variant="default" leftSection={<IconGitBranch size={14} aria-hidden="true" />}
                onClick={() => setWorktreeReview(true)}>Worktree review</Button>
            </div>
          </div>
          <div className="dashboard">
            <LocalActivity scope={scope} />
            <SavedReview scope={scope} coverage={coverage} unavailable={unavailable} job={job} notice={notice}
              onReview={openConsent} onBrowse={() => setBrowseFindings(true)} />
          </div>
        </div>}
      </Tabs.Panel>
      <Tabs.Panel value="activity">
        <div className="frame content">
          <h1 className="page-title">Activity</h1>
          <p className="muted note peer-description">Example of an adjacent Pi Make tab.</p>
          <LocalActivity scope="all" />
        </div>
      </Tabs.Panel>
    </Tabs>
    <Modal opened={worktreeReview} onClose={() => setWorktreeReview(false)} title="Worktree review" centered size="sm">
      {worktreeReview && <WorktreeReview />}
    </Modal>
    <Consent batch={batch} onClose={() => setBatch(null)} onApprove={approve} />
  </main>;
}

createRoot(document.getElementById('root')!).render(<MantineProvider theme={theme} forceColorScheme="light">
  <PromptTrendsMockup />
  {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar" />}
</MantineProvider>);
