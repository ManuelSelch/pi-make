import { Alert, Badge, Button, Modal, Pagination, Progress, Select } from '@mantine/core';
import { IconAlertCircle, IconArrowLeft, IconChevronDown, IconListCheck, IconRepeat } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { periods, pretendDestination, projectLabel, scopes, type Episode, type FindingFilters, type Scope, episodesFor, findingsFor, reviewSummary } from './fixtures';
import { StackedBreakdown } from './charts';

export type ReviewBatch = { scope: Scope; pending: Episode[]; reused: number };
export type ReviewJob = ReviewBatch & { step: number };

function Excerpt({ episode }: { episode: Episode }) {
  return <dl className="excerpt">
    <dt>Request</dt><dd>{episode.excerpt[0]}</dd>
    <dt>Follow-up</dt><dd>{episode.excerpt[1]}</dd>
  </dl>;
}

export function Consent({ batch, onClose, onApprove }: { batch: ReviewBatch | null; onClose: () => void; onApprove: (batch: ReviewBatch) => void }) {
  const count = batch?.pending.length ?? 0;
  return <Modal opened={!!batch} onClose={onClose} centered size="md" title="Review before sending" closeButtonProps={{ 'aria-label': 'Close consent' }}>
    {batch && <div className="consent" data-element="Episode review consent">
      <p className="muted note">{projectLabel(batch.scope)}, {periods.current.label}</p>
      {count > 0 ? <>
        <p><strong>Simulated destination:</strong> {pretendDestination}</p>
        <p className="muted">The mock would send only the excerpts below. Nothing is actually sent.</p>
        <div className="payload" aria-label="Exact excerpt text">
          {batch.pending.map(episode => <section key={episode.id}>
            <h3>{episode.title}</h3><p className="muted note">{projectLabel(episode.project)}, {episode.date}</p>
            <Excerpt episode={episode} />
          </section>)}
        </div>
      </> : <p>No new episodes. Nothing needs to be sent.</p>}
      {batch.reused > 0 && <p className="muted">{batch.reused} {batch.reused === 1 ? 'completed episode is' : 'completed episodes are'} reusable and won’t be resent.</p>}
      <div className="consent-actions">
        <Button size="xs" variant="default" onClick={onClose}>{count ? 'Cancel' : 'Done'}</Button>
        {count > 0 && <Button size="xs" onClick={() => onApprove(batch)}>Approve mock review</Button>}
      </div>
    </div>}
  </Modal>;
}

function Finding({ episode }: { episode: Episode }) {
  if (!episode.finding) return null;
  return <details className="finding" data-element={episode.finding.kind}>
    <summary>
      <span className="finding-copy"><Badge size="xs" variant="light" color={episode.finding.kind === 'Missed requirement' ? 'orange' : 'blue'}>{episode.finding.kind}</Badge>
        <strong>{episode.finding.summary}</strong><small>{episode.worktree} / {episode.session} / {episode.date}</small></span>
      <IconChevronDown size={16} aria-hidden="true" />
    </summary>
    <Excerpt episode={episode} />
  </details>;
}

export function FindingsPage({ scope, savedIds, onBack }: {
  scope: Scope; savedIds: readonly string[]; onBack: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const [filters, setFilters] = useState<FindingFilters>({ project: scope });
  const [page, setPage] = useState(1);
  const byProject = findingsFor(savedIds, { project: filters.project });
  const byWorktree = byProject.filter(episode => episode.worktree === filters.worktree);
  const findings = findingsFor(savedIds, filters);
  const options = (values: string[]) => [...new Set(values)].sort();
  const pageSize = 5;
  const pages = Math.ceil(findings.length / pageSize);
  const offset = (page - 1) * pageSize;
  const visible = findings.slice(offset, offset + pageSize);
  const groups = scopes.filter(({ value }) => visible.some(episode => episode.project === value));
  function update(next: FindingFilters) { setFilters(next); setPage(1); }

  return <section className="frame content findings-page" aria-labelledby="findings-page-heading">
    <Button size="xs" variant="subtle" color="gray" leftSection={<IconArrowLeft size={14} aria-hidden="true" />} onClick={onBack}>
      Back to overview
    </Button>
    <h1 className="page-title" id="findings-page-heading" ref={heading} tabIndex={-1}>Findings</h1>
    <p className="muted note">Browse saved episode reviews by project, worktree, and session.</p>
    <div className="surface findings-results">
    <div className="findings-filters">
      <Select size="xs" label="Project" value={filters.project} data={scopes} allowDeselect={false}
        onChange={value => {
          const project = scopes.find(item => item.value === value)?.value;
          if (project) update({ project });
        }} />
      <Select size="xs" label="Worktree" value={filters.worktree ?? null} placeholder={filters.project === 'all' ? 'Select a project first' : 'All worktrees'}
        data={options(byProject.map(episode => episode.worktree))} clearable disabled={filters.project === 'all'}
        onChange={worktree => update({ project: filters.project, worktree: worktree ?? undefined })} />
      <Select size="xs" label="Session" value={filters.session ?? null} placeholder={filters.worktree ? 'All sessions' : 'Select a worktree first'}
        data={options(byWorktree.map(episode => episode.session))} clearable disabled={!filters.worktree}
        onChange={session => update({ ...filters, session: session ?? undefined })} />
    </div>
    <p className="muted note" role="status">{findings.length ? `Showing ${offset + 1}–${offset + visible.length} of ${findings.length} findings` : 'No findings in this scope'}, {periods.current.label}.</p>
    {groups.map(project => <section key={project.value} className="findings-group" aria-label={project.label}>
      <h3>{project.label}</h3>
      {visible.filter(episode => episode.project === project.value).map(episode => <Finding key={episode.id} episode={episode} />)}
    </section>)}
    {pages > 1 && <Pagination size="xs" total={pages} value={page} onChange={setPage} />}
    </div>
  </section>;
}

export function JobProgress({ job }: { job: ReviewJob }) {
  const count = job.pending.length;
  return <div className="job" role="status" data-element="Background review progress">
    <strong>{job.step === count ? 'Collecting findings…' : `Reviewing ${job.step + 1} of ${count} episodes…`}</strong>
    <span>{projectLabel(job.scope)}. Saved findings stay visible.</span>
    <Progress aria-label="Episodes processed" size="xs" value={job.step / count * 100} animated={false} />
  </div>;
}

export function SavedReview({ scope, coverage, unavailable, job, notice, onReview, onBrowse }: {
  scope: Scope; coverage: ReturnType<typeof episodesFor>; unavailable: boolean;
  job: ReviewJob | null; notice: string | null; onReview: () => void; onBrowse: () => void;
}) {
  const findingsCount = coverage.saved.filter(episode => episode.finding).length;
  const { saved, pending, eligible } = coverage;
  const { outcomes, patterns } = reviewSummary(saved);
  return <section className="surface saved" aria-labelledby="findings-heading" data-element="Saved findings and review coverage">
    <div className="surface-header">
      <div className="section-head"><h2 id="findings-heading">Episode review</h2><IconListCheck className="section-icon" size={17} aria-hidden="true" /></div>
      <p className="muted note">{projectLabel(scope)}, {periods.current.label}</p>
    </div>
    <div className="coverage">
      <div><strong>{saved.length}/{eligible}</strong><span>eligible episodes reviewed</span></div>
      <div><strong>{pending.length}</strong><span>new</span></div>
    </div>
    <div className="review-action">
      <Button fullWidth size="xs" disabled={unavailable || !!job} onClick={onReview}>{pending.length ? 'Review new episodes' : 'Check reusable reviews'}</Button>
      {unavailable && <Alert color="gray" icon={<IconAlertCircle size={16} />} title="Episode review unavailable" data-element="Unavailable review notice">Local activity and saved findings are still available.</Alert>}
      {job && <JobProgress job={job} />}
      {notice && !job && <p className="muted note" role="status">{notice}</p>}
    </div>
    {saved.length > 0 && <section className="review-summary" aria-label="Reviewed episode outcomes">
      <h3>What the reviews found</h3>
      <p className="muted note">Selected episodes only, not a project failure rate.</p>
      <StackedBreakdown rows={outcomes} mode="count" countLabel="reviewed" series={[
        { label: 'Missed requirement', tone: 'amber' },
        { label: 'New refinement', tone: 'blue' },
        { label: 'No finding', tone: 'gray' },
      ]} />
    </section>}
    <section className="review-summary" aria-label="Recurring corrections">
      <div className="section-head"><h3>Recurring corrections</h3><IconRepeat className="section-icon" size={16} aria-hidden="true" /></div>
      {patterns.length > 0 ? <div className="pattern-list">
        {patterns.map(pattern => <div key={pattern.label} className="pattern-row">
          <p><strong>{pattern.label}</strong><small>{pattern.count} episodes / {pattern.worktrees} worktrees</small></p>
          <div className="breakdown-track" role="img" aria-label={`${pattern.count} of ${saved.length} reviewed episodes`}>
            <span className="chart-amber" style={{ width: `${pattern.count / saved.length * 100}%` }} />
          </div>
        </div>)}
        <p className="muted note">Share of {saved.length} reviewed episodes. Expand details in Browse findings only if you need the evidence.</p>
      </div> : <p className="muted note">No correction pattern has repeated in this scope yet.</p>}
    </section>
    {findingsCount > 0 ? <Button mt="sm" fullWidth size="xs" variant="default" onClick={onBrowse}>Browse findings ({findingsCount})</Button>
      : <p className="muted empty-findings">No findings in the {saved.length} reviewed {saved.length === 1 ? 'episode' : 'episodes'}.</p>}
  </section>;
}
