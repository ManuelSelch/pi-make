import '@mantine/core/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { ActionIcon, Badge, Button, createTheme, Group, MantineProvider, Paper, Stack, Text, Textarea } from '@mantine/core';
import { IconArrowUp, IconPlayerPause, IconPlayerPlay, IconRobot } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';

const params = new URLSearchParams(location.search);
if (params.get('embed') === '1') document.documentElement.dataset.embedded = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
const theme = createTheme({ defaultRadius: 'md', fontFamily: 'system-ui, sans-serif' });
const branch = 'software-factory/pic-42-sidebar-focus';
const branchStates = ['running', 'green', 'failed', 'main', 'working'] as const;
type Phase = typeof branchStates[number] | 'done';
const phaseNames: Record<Phase, string> = {
  running: 'Branch CI running', green: 'Branch CI passed', failed: 'Branch CI failed',
  main: 'CI on main', working: 'Working', done: 'Done',
};

function RunPreview() {
  const initial = branchStates.find(state => state === params.get('state')) ?? 'running';
  const [phase, setPhase] = useState<Phase>(initial);
  const [approved, setApproved] = useState(initial === 'failed' || initial === 'main');
  const [paused, setPaused] = useState(false);
  const [message, setMessage] = useState('');
  const [sentMessage, setSentMessage] = useState('');
  const canPause = phase !== 'main' && phase !== 'done';
  const canApprove = !approved && (phase === 'running' || phase === 'green');
  const canSteer = phase !== 'main' && phase !== 'done';
  function update(next: Phase, approval = approved, hold = paused) {
    setPhase(next === 'green' && approval && !hold ? 'main' : next);
    setApproved(approval);
    setPaused(hold);
  }
  return <main className="session">
    <Text fw={600} size="sm">Keep session focus after sidebar changes</Text>
    <Paper component="section" withBorder p="sm" mt="sm" aria-label="Factory run in this session" data-element="Factory session run">
      <Stack gap="xs">
        <Group justify="space-between" align="start">
          <Group gap="xs"><IconRobot size={17} aria-hidden /><Text fw={650} size="sm">Tiny Software Factory</Text><Text c="dimmed" size="xs">PIC-42</Text></Group>
          {canPause && <ActionIcon variant="subtle" color="gray" aria-label={paused ? 'Resume run' : 'Pause run'} onClick={() => update(phase, approved, !paused)}>{paused ? <IconPlayerPlay size={16}/> : <IconPlayerPause size={16}/>}</ActionIcon>}
        </Group>
        <Group gap="xs" aria-live="polite" data-element="CI and approval status">
          <Badge variant="light" color={phase === 'failed' ? 'red' : phase === 'green' || phase === 'done' ? 'green' : 'blue'}>{phaseNames[phase]}</Badge>
          {phase !== 'done' && <Text size="xs" c="dimmed">{approved ? 'Run approved' : 'Approval pending'}</Text>}
          {paused && <Text size="xs" c="orange">Publication paused</Text>}
        </Group>
        {phase !== 'working' && phase !== 'done' && <Text size="xs" c="dimmed" className="ref">{phase === 'main' ? 'main' : branch} <code>8a91d2e</code></Text>}
        {phase === 'failed' && <Text size="sm">Automatic repairs stopped. Send a message to continue this run.</Text>}
        {phase === 'done' && <Text size="sm">Main CI passed. Session archived.</Text>}
        {(canApprove || phase === 'failed') && <Group gap="xs">
          {canApprove && <Button size="compact-sm" onClick={() => update(phase, true)}>Approve run</Button>}
          {phase === 'failed' && <Button size="compact-sm" variant="light" onClick={() => update('running')}>Recheck CI</Button>}
        </Group>}
      </Stack>
    </Paper>
    <Group gap="xs" mt="md" data-element="Mock CI controls">
      <Text size="xs" c="dimmed">Simulate CI:</Text>
      {(phase === 'working' || phase === 'running') && <Button variant="default" size="compact-xs" onClick={() => update('green')}>Branch CI passes</Button>}
      {phase === 'running' && <Button variant="default" size="compact-xs" onClick={() => update('failed')}>Repair limit reached</Button>}
      {phase === 'main' && <Button variant="default" size="compact-xs" onClick={() => update('done')}>Main CI passes</Button>}
    </Group>
    {sentMessage && <Paper className="message" p="sm" mt="lg" aria-label="Your message"><Text size="sm">{sentMessage}</Text></Paper>}
    {canSteer && <form className="composer" data-element="Existing session composer" onSubmit={event => {
      event.preventDefault();
      if (!message.trim()) return;
      setSentMessage(message.trim());
      setMessage('');
      update('working');
    }}>
      <Textarea aria-label="Message" placeholder="Send a message" value={message} onChange={event => setMessage(event.currentTarget.value)} autosize minRows={2}/>
      <ActionIcon type="submit" size="lg" aria-label="Send message" disabled={!message.trim()}><IconArrowUp size={18}/></ActionIcon>
    </form>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<MantineProvider theme={theme} defaultColorScheme="dark"><RunPreview/>{import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar"/>}</MantineProvider>);
