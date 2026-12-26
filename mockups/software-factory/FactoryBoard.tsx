import { ActionIcon, Button } from '@mantine/core';
import { IconArrowBackUp, IconArrowUpRight, IconCheck, IconCircle, IconClipboardList, IconClock, IconFileText, IconGitBranch, IconList, IconRobot, IconTimelineEvent, IconTriangle } from '@tabler/icons-react';
import { phases, queued, recent, type Run } from './fixtures';

export type Evidence = 'ci' | 'ci-recent';
type Props = { run?: Run; openSession: () => void; openEvidence: (kind: Evidence) => void };

function PhaseStrip({ run }: { run: Run }) {
  const repair = run.note?.kind;
  return <div className="phase-map" data-blocked={repair === 'question'} data-element="Factory loop diagram">
    <ol className="phase-strip" aria-label="Run progress">
      {phases.map((label, index) => {
        const current = index === run.phase;
        const paused = current && repair === 'question';
        const done = index < run.phase;
        const failed = (repair === 'local' && label === 'Local checks') || (repair === 'ci' && label === 'CI on main');
        return <li key={label} aria-current={current && !paused ? 'step' : undefined} data-step={failed ? 'failed' : done ? 'done' : paused ? 'paused' : current ? 'current' : 'pending'}>
          {paused && <span className="blocked-node" aria-current="step" data-element="Blocked step">
            <span>Blocked</span><span className="phase-marker" aria-hidden="true"><IconCircle size={8} fill="currentColor" /></span>
          </span>}
          <span className="phase-marker" aria-hidden="true">{failed ? '!' : done ? <IconCheck size={12} /> : current && !paused ? <IconCircle size={8} fill="currentColor" /> : <i />}</span>
          <span>{label}{failed && <span className="sr-only"> failed on the previous attempt</span>}</span>
        </li>;
      })}
    </ol>
    <ul className="return-paths" aria-label="Retry paths" data-element="Failure return paths">
      <li className="return-path local-return" data-active={repair === 'local'}>
        <span className="return-label"><IconArrowBackUp size={13} aria-hidden /> Local checks fail<span className="return-destination"> → Implementing</span></span>
      </li>
      <li className="return-path ci-return" data-active={repair === 'ci'}>
        <span className="return-label"><IconArrowBackUp size={13} aria-hidden /> Main CI fails<span className="return-destination"> → Implementing</span></span>
      </li>
    </ul>
  </div>;
}

function RunCard({ run, openSession, openEvidence }: Props & { run: Run }) {
  const note = run.note;
  const showCi = note?.kind === 'ci' || note?.kind === 'blocked' || phases[run.phase] === 'CI on main';
  const NoteIcon = note?.kind === 'blocked' ? IconTriangle : IconArrowBackUp;
  return <article className="run-card" data-element="Factory run card">
    <div className="run-head">
      <span className="ticket">{run.ticket}</span>
      <ActionIcon size="sm" variant="subtle" color="gray" aria-label={note?.kind === 'question' ? 'Open session to answer' : 'Open session'} data-element="Open factory session" onClick={openSession}><IconArrowUpRight size={15} /></ActionIcon>
    </div>
    <h3>{run.title}</h3>
    <div className="stage-time"><IconClock size={13} aria-hidden />{run.clock} in this state</div>
    <PhaseStrip run={run} />
    {(note?.kind === 'merge' || note?.kind === 'blocked') && <div className="run-note" data-tone={note.kind} data-element="Factory conflict or handoff">
      <NoteIcon size={16} aria-hidden /><div><strong>{note.title}</strong><p>{note.detail}</p></div>
    </div>}
    {showCi && <div className="run-actions" data-element="Factory CI evidence">
      <Button variant="subtle" color="gray" size="compact-sm" leftSection={<IconFileText size={14} />} onClick={() => openEvidence('ci')}>CI run</Button>
    </div>}
  </article>;
}

export function PanelBar() {
  return <div className="panel-bar" aria-label="Workspace views">
    <span><IconList size={15} /> Files</span><span><IconClipboardList size={15} /> Tasks</span>
    <strong aria-current="page"><IconTimelineEvent size={15} /> Factory</strong>
  </div>;
}

export function FactoryBoard({ run, openSession, openEvidence }: Props) {
  const needsYou = run?.note?.kind === 'question' || run?.note?.kind === 'blocked';
  const queue = run ? queued : [];
  return <div className="factory-scroll">
    <header className="factory-head" data-element="Factory heading">
      <div><h1>Factory</h1><div className="target"><IconGitBranch size={13} aria-hidden /> Direct to <code>main</code></div></div>
      <span className="worker" data-busy={!!run && !needsYou}><i />{run && !needsYou ? 'Worker active' : 'Worker idle'}</span>
    </header>
    <section className="factory-section" aria-labelledby="active-title">
      <h2 id="active-title"><IconRobot size={16} aria-hidden />{needsYou ? 'Needs attention' : 'Active run'}</h2>
      {run ? <RunCard run={run} openSession={openSession} openEvidence={openEvidence} /> : <div className="idle-card">No active run</div>}
    </section>
    <section className="factory-section" aria-labelledby="queue-title" data-element="Factory queue">
      <h2 id="queue-title"><IconList size={16} aria-hidden /> Queue <span className="count">{queue.length}</span></h2>
      <div className="task-list">{queue.length ? queue.map(task => <div className="task-row" key={task.ticket}><span className="ticket">{task.ticket}</span><span>{task.title}</span></div>) : <div className="empty-row">No tasks assigned to TSF in Todo</div>}</div>
    </section>
    <section className="factory-section" aria-labelledby="recent-title" data-element="Factory recent results">
      <h2 id="recent-title"><IconCheck size={16} aria-hidden /> Recently done</h2>
      <div className="task-list">{recent.map(task => <div className="task-row" key={task.ticket}><span className="ticket">{task.ticket}</span><span>{task.title}<time>{task.clock}</time></span><ActionIcon aria-label={'View CI run for ' + task.ticket} variant="subtle" color="gray" onClick={() => openEvidence('ci-recent')}><IconArrowUpRight size={15} /></ActionIcon></div>)}</div>
    </section>
  </div>;
}
