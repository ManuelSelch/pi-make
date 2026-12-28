import '@mantine/core/styles.css';
import '../dev-toolbar/embed.css';
import './style.css';
import { Alert, Button, Group, MantineProvider, Modal, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import { IconAlertCircle, IconSettings } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';

const params = new URLSearchParams(location.search);
const missingPython = params.get('state') === 'missing-python';
if (params.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();

const plugins = {
  review: { name: 'Follow-up Review', description: 'Find feedback after handoffs in saved worktree sessions.', label: 'Explanation model', placeholder: 'provider/model', secret: 'OpenRouter API key' },
  kaneo: { name: 'Kaneo', description: 'Read-only Kaneo project tasks.', label: 'Server URL', placeholder: 'https://kaneo.example.com', secret: 'API key' },
} as const;
type PluginId = keyof typeof plugins;
type Configuration = { value: string; hasKey: boolean };
const initial = { review: null, kaneo: null } satisfies Record<PluginId, Configuration | null>;

function ConfigurePlugin({ id, saved, onClose, onSave }: {
  id: PluginId;
  saved: Configuration | null;
  onClose: () => void;
  onSave: (value: Configuration | null) => void;
}) {
  const plugin = plugins[id];
  const [value, setValue] = useState(saved?.value || '');
  const [hasKey, setHasKey] = useState(false);
  const [removing, setRemoving] = useState(false);
  return <Modal opened onClose={onClose} title={removing ? `Remove ${plugin.name} configuration?` : `Configure ${plugin.name}`}
    centered size="sm" closeButtonProps={{ 'aria-label': 'Close' }}>
    {removing ? <Stack gap="md">
      <Text size="sm">This removes the saved settings and API key. Reload the plugin to apply the change.</Text>
      <Group justify="end" gap="xs">
        <Button color="red" onClick={() => onSave(null)}>Remove configuration</Button>
      </Group>
    </Stack> : <form onSubmit={event => {
      event.preventDefault();
      onSave({ value: value.trim(), hasKey: Boolean(saved?.hasKey || hasKey) });
    }}>
      <Stack gap="sm">
        <TextInput type={id === 'kaneo' ? 'url' : 'text'} label={plugin.label} placeholder={plugin.placeholder}
          value={value} onChange={event => setValue(event.currentTarget.value)}/>
        <PasswordInput label={plugin.secret} autoComplete="new-password" placeholder={saved?.hasKey ? 'Leave blank to keep saved value' : undefined}
          onChange={event => setHasKey(Boolean(event.currentTarget.value))}/>
        <Group justify="space-between" gap="xs" mt="xs">
          {saved && <Button type="button" variant="subtle" color="red" size="compact-sm" onClick={() => setRemoving(true)}>Remove configuration</Button>}
          <Button type="submit" ml="auto">Save</Button>
        </Group>
      </Stack>
    </form>}
  </Modal>;
}

function Preview() {
  const [editing, setEditing] = useState<PluginId | null>(null);
  const [saved, setSaved] = useState<Record<PluginId, Configuration | null>>(initial);
  const [applied, setApplied] = useState<Record<PluginId, Configuration | null>>(initial);
  const [scan, setScan] = useState(false);
  const error = !scan ? '' : missingPython
    ? 'Python 3.9 was found on the host. Install Python 3.10 or later, then scan again.'
    : !applied.review?.value ? 'Set the explanation model in Follow-up Review settings, then reload the plugin.'
    : '';
  return <main className="workspace">
    <section className="plugins" aria-label="Plugin settings">
      <h1>Plugins</h1>
      {(Object.keys(plugins) as PluginId[]).map(id => {
        const plugin = plugins[id];
        const pending = applied[id] !== saved[id];
        return <section className="plugin-row" key={id} aria-label={`${plugin.name} plugin`}>
          <h2>{plugin.name}</h2>
          <p>{plugin.description}</p>
          <Group gap="xs">
            <Button size="xs" variant="default" aria-label={`Configure ${plugin.name}`} leftSection={<IconSettings size={15}/>} onClick={() => setEditing(id)}>Configure</Button>
            {pending && <Button size="xs" variant="light" aria-label={`Reload ${plugin.name}`} onClick={() => {
              setApplied({ ...applied, [id]: saved[id] });
              if (id === 'review') setScan(false);
            }}>Reload plugin</Button>}
          </Group>
          {pending && <p role="status">Settings pending. Reload {plugin.name} to apply.</p>}
        </section>;
      })}
    </section>
    <aside className="review" aria-label="Follow-up Review panel">
      <h2>Follow-up Review</h2>
      <p>Scan the current worktree for follow-ups.</p>
      <Button size="xs" onClick={() => setScan(true)}>Scan worktree</Button>
      {error && <Alert mt="md" color="red" icon={<IconAlertCircle size={16}/>}>{error}</Alert>}
      {scan && !error && <section className="batch" aria-label="Batch preview">
        <h3>Review before sending</h3>
        <p>40 candidates prepared from 405 eligible. Python 3.15.2 (/opt/homebrew/bin/python3)</p>
        <p>Nothing has been sent. Ranking and explanations require your approval.</p>
      </section>}
    </aside>
    {editing && <ConfigurePlugin id={editing} saved={saved[editing]} onClose={() => setEditing(null)} onSave={value => {
      setSaved({ ...saved, [editing]: value });
      setEditing(null);
    }}/>}
    {import.meta.env.DEV && <Agentation/>}
  </main>;
}

createRoot(document.getElementById('root')!).render(<MantineProvider><Preview/></MantineProvider>);
