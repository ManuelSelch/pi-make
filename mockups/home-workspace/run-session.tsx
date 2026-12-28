import { ActionIcon, Button, Menu, Modal, Textarea } from '@mantine/core';
import { IconArrowLeft, IconDots, IconRobot } from '@tabler/icons-react';
import { useState } from 'react';
import { stageLabel, type Run } from './sample';

type SessionUpdate = (patch: Partial<Pick<Run, 'stage' | 'status' | 'returnedFrom'>>) => void;

export function RunSession({ run, backLabel, onBack, onUpdate }: { run: Run; backLabel: string; onBack: () => void; onUpdate: SessionUpdate }) {
  const [message, setMessage] = useState('');
  const [replies, setReplies] = useState<string[]>([]);
  const [dialog, setDialog] = useState<'review' | 'cancel'>();
  const [requestChanges, setRequestChanges] = useState(false);
  const [feedback, setFeedback] = useState('');
  const approval = run.status === 'Needs review' && run.stage === 'approval';
  const blocked = run.status === 'Checks blocked';
  const live = run.status !== 'Cancelled' && run.status !== 'Queued' && run.status !== 'Done';
  const prompt = approval ? 'Local checks passed. The candidate is ready to review before push.' : blocked ? 'Local checks didn’t pass. Review the failure, then retry the checks.' : run.status === 'Question' ? 'Should the project filter stay selected when you reopen the workspace?' : run.status === 'Needs review' ? 'The implementation is ready for feedback.' : run.status === 'In progress' ? 'The run is in progress.' : run.status === 'Queued' ? 'This run is queued.' : run.status === 'Done' ? 'This run is complete.' : 'This run was cancelled.';
  return <section className="run-session" aria-label="Factory run session" data-element="Run session transcript">
    <Button className="session-back" color="gray" variant="subtle" size="compact-sm" leftSection={<IconArrowLeft size={15} />} onClick={onBack}>{backLabel}</Button>
    <div className="surface transcript">
      <header className="transcript-header">
        <div><h2>{run.title}</h2><small>{run.id} / {run.repo} / {run.status === 'Cancelled' ? 'Cancelled' : stageLabel(run)}</small></div>
        {live && <Menu position="bottom-end" withinPortal>
          <Menu.Target><ActionIcon variant="subtle" color="gray" aria-label="Run actions"><IconDots size={18} /></ActionIcon></Menu.Target>
          <Menu.Dropdown><Menu.Item color="red" onClick={() => setDialog('cancel')}>Cancel run</Menu.Item></Menu.Dropdown>
        </Menu>}
      </header>
      <div className="transcript-messages" aria-live="polite">
        <section className="transcript-card" data-element="Factory transcript action card">
          <h3><IconRobot size={16} aria-hidden /> Tiny Software Factory</h3>
          <p>{prompt}</p>
          {run.note && <p>{run.note}</p>}
          {approval && <Button size="compact-sm" onClick={() => { setRequestChanges(false); setFeedback(''); setDialog('review'); }}>Review candidate</Button>}
          {blocked && <Button size="compact-sm" onClick={() => { onUpdate({ status: 'In progress' }); setReplies(current => [...current, 'Local checks restarted.']); }}>Retry local checks</Button>}
        </section>
        {replies.map((reply, index) => <p className="transcript-reply" key={index}>{reply}</p>)}
      </div>
      {live && <form className="session-composer" onSubmit={event => {
        event.preventDefault();
        if (!message.trim()) return;
        setReplies(current => [...current, message.trim()]);
        setMessage('');
        if (run.status === 'Question') onUpdate({ status: 'In progress' });
      }}>
        <Textarea aria-label="Message for the agent" placeholder={run.status === 'Question' ? 'Reply to the agent…' : 'Message the agent…'} value={message} onChange={event => setMessage(event.currentTarget.value)} autosize minRows={2} />
        <Button type="submit" size="compact-sm" disabled={!message.trim()}>{run.status === 'Question' ? 'Reply' : 'Send'}</Button>
      </form>}
    </div>
    <Modal opened={!!dialog} onClose={() => setDialog(undefined)} title={dialog === 'cancel' ? 'Cancel run?' : 'Review before push'} centered>
      {dialog === 'cancel' ? <>
        <p>Factory will stop work on this run. The session, branch and worktree are kept.</p>
        {run.stage === 'ci' && <p>Published commits and remote CI are not affected.</p>}
        <div className="dialog-actions"><Button variant="default" data-autofocus onClick={() => setDialog(undefined)}>Keep run</Button><Button color="red" onClick={() => { onUpdate({ status: 'Cancelled' }); setDialog(undefined); }}>Cancel run</Button></div>
      </> : <>
        <strong>{run.id} / Local checks passed</strong>
        <p className="dialog-detail">Candidate c2e481d → main</p>
        <pre className="candidate-diff" aria-label="Candidate diff">{'- restoreFocus();\n+ restoreFocus(previousSessionId);'}</pre>
        {requestChanges ? <form onSubmit={event => {
          event.preventDefault();
          if (!feedback.trim()) return;
          setReplies(current => [...current, feedback.trim()]);
          onUpdate({ stage: 'implement', status: 'In progress', returnedFrom: 'approval' });
          setDialog(undefined);
        }}>
          <Textarea label="Feedback for the agent" value={feedback} onChange={event => setFeedback(event.currentTarget.value)} />
          <div className="dialog-actions"><Button variant="default" onClick={() => setRequestChanges(false)}>Back</Button><Button type="submit" disabled={!feedback.trim()}>Send feedback</Button></div>
        </form> : <div className="dialog-actions"><Button variant="default" onClick={() => setRequestChanges(true)}>Request changes</Button><Button onClick={() => { onUpdate({ stage: 'ci', status: 'In progress', returnedFrom: undefined }); setDialog(undefined); }}>Approve push</Button></div>}
      </>}
    </Modal>
  </section>;
}
