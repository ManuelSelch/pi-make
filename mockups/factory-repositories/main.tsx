import '@mantine/core/styles.css';
import './styles.css';
import '../dev-toolbar/embed.css';
import { ActionIcon, Alert, Button, createTheme, Group, MantineProvider, Modal, Select, Stack, Switch, Text } from '@mantine/core';
import { IconGitBranch, IconPencil, IconPlus, IconRobot, IconSettings, IconTrash } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';

const params = new URLSearchParams(location.search);
const state = params.get('state');
const theme = createTheme({ fontFamily: 'system-ui, sans-serif', defaultRadius: 'md' });
const projects = [
  { id: 'pi-make', target: 'example/pi-make', branch: 'main', project: 'Pi Make' },
  { id: 'pi-sdk', target: 'example/pi-sdk', branch: 'main', project: 'Pi SDK' },
  { id: 'studio-pilot', target: 'example/studio-pilot', branch: 'main', project: 'StudioPilot' },
];
const mapped = state === 'no-mappings' ? [] : projects;
const initial = state === 'empty' || state === 'no-mappings' ? [] : [
  { id: 'pi-make', account: 'Factory', busy: false }, { id: 'pi-sdk', account: 'Factory', busy: true },
];

function RepositorySettings() {
  const [repos, setRepos] = useState(initial);
  const [editing, setEditing] = useState<string>();
  const [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const available = mapped.filter(repo => !repos.some(item => item.id === repo.id));
  const target = mapped.find(repo => repo.id === (editing ?? selected));
  const current = repos.find(repo => repo.id === editing);
  function cancel() { setEditing(undefined); setAdding(false); setSelected(null); setAccount(null); }
  function remove(id: string) {
    const target = mapped.find(repo => repo.id === id);
    if (!target || !repos.some(repo => repo.id === id && !repo.busy)) return;
    setRepos(previous => previous.filter(repo => repo.id !== id));
    setNotice(`${target.target} removed from Factory.`);
  }
  function save() {
    if (!target || !account || current?.busy) return;
    setRepos(previous => editing ? previous.map(repo => repo.id === editing ? { ...repo, account } : repo) : [...previous, { id: target.id, account, busy: false }]);
    setNotice('');
    cancel();
  }
  return <Stack gap="md" data-element="Factory repository settings">
    <Group justify="space-between" gap="xs">
      <Text fw={650}>Repositories</Text>
      {!adding && !editing && <Button variant="light" size="compact-sm" leftSection={<IconPlus size={14}/>} onClick={() => { setNotice(''); setAdding(true); }}>Add repository</Button>}
    </Group>
    {!repos.length && !adding && <Text size="sm" c="dimmed">No repositories enabled.</Text>}
    {!!repos.length && <div className="repo-list" data-element="Configured repositories">{repos.map(repo => {
      const details = mapped.find(item => item.id === repo.id);
      if (!details) return null;
      return <div key={repo.id} className="repo-row" data-element="Configured repository">
        <IconGitBranch size={16} aria-hidden />
        <div><Text size="sm" fw={600}>{details.target}</Text><Text size="xs" c="dimmed">{details.project} / {repo.account}{repo.busy ? ' / Work in progress' : ''}</Text></div>
        <Group gap={2} wrap="nowrap">
          <ActionIcon variant="subtle" color="gray" aria-label={`Edit ${details.target}`} disabled={repo.busy || adding || !!editing} onClick={() => { setNotice(''); setEditing(repo.id); setAccount(repo.account); }}><IconPencil size={16}/></ActionIcon>
          <ActionIcon variant="subtle" color="gray" aria-label={`Remove ${details.target} from Factory`} disabled={repo.busy || adding || !!editing} onClick={() => remove(repo.id)}><IconTrash size={16}/></ActionIcon>
        </Group>
      </div>;
    })}</div>}
    {notice && <Text role="status" c="dimmed" size="sm">{notice}</Text>}
    {(adding || editing) && <form onSubmit={event => { event.preventDefault(); save(); }} data-element={editing ? 'Edit worker account' : 'Add repository'}>
      <Stack gap="sm">
        {adding && <Select label="Mapped repository" placeholder="Choose a repository" data={available.map(repo => ({ value: repo.id, label: `${repo.target} (${repo.project})` }))} value={selected} onChange={value => { setSelected(value); setAccount(null); }} searchable disabled={!available.length}/>}
        {adding && !available.length && <Alert color="orange" variant="light">{mapped.length ? 'All mapped repositories are enabled.' : 'Map a repository to a Kaneo project in Tasks first.'}</Alert>}
        {target && <>
          <Group gap={6} c="dimmed"><IconGitBranch size={15}/><Text size="sm">{target.target} → <code>{target.branch}</code></Text></Group>
          <Select label="Kaneo account" placeholder="Choose the worker account" data={['Factory', 'Automation']} value={account} onChange={setAccount}/>
        </>}
        <Group justify="end" gap="xs"><Button variant="default" onClick={cancel}>Cancel</Button><Button type="submit" disabled={!target || !account || account === current?.account}>Save</Button></Group>
      </Stack>
    </form>}
  </Stack>;
}

function Mockup() {
  const [opened, setOpened] = useState(true);
  return <div className="settings-shell">
    <aside><IconSettings size={19}/> Settings<span>Plugins</span></aside>
    <main><h1>Plugins</h1><Group className="plugin-row" gap="sm"><IconRobot size={20}/><div><Text fw={650}>Software Factory</Text><Text size="xs" c="dimmed">Queue and progress board</Text></div><ActionIcon variant="subtle" color="gray" aria-label="Configure Software Factory" onClick={() => setOpened(true)}><IconSettings size={17}/></ActionIcon><Switch checked readOnly aria-label="Software Factory enabled"/></Group></main>
    <Modal opened={opened} onClose={() => setOpened(false)} title="Configure Software Factory" centered keepMounted><RepositorySettings/></Modal>
  </div>;
}

if (params.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
const root = createRoot(document.getElementById('root')!);
import.meta.hot?.dispose(() => root.unmount());
root.render(<MantineProvider theme={theme} forceColorScheme="dark"><Mockup/>{import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar"/>}</MantineProvider>);
