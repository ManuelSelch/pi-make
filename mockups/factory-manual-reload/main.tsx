import '@mantine/core/styles.css';
import '../dev-toolbar/embed.css';
import { ActionIcon, Alert, Badge, Box, createTheme, Divider, Group, MantineProvider, Paper, Select, Stack, Text, Title } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import { Agentation } from 'agentation';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { seedAgentationSettings } from '../dev-toolbar/agentation-settings';

const params = new URLSearchParams(location.search);
if (params.get('embed') === '1') document.body.dataset.devPreview = 'true';
if (import.meta.env.DEV) seedAgentationSettings();
const theme = createTheme({ defaultRadius: 'sm', primaryColor: 'blue' });
const tasks = ['Restore the project filter', 'Document plugin lifecycle events', 'Tidy session shortcuts'];

function FactoryWorkflowMockup() {
  const [repo, setRepo] = useState('pi-chat');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [status, setStatus] = useState('All statuses');
  const runs = scanned && repo === 'pi-chat' ? tasks.slice(0, 2) : [];
  const queued = scanned && repo === 'pi-chat' ? tasks.slice(2) : [];

  async function reload() {
    setBusy(true);
    setError(false);
    await new Promise(resolve => setTimeout(resolve, 450));
    setBusy(false);
    if (params.get('state') === 'error') setError(true);
    else setScanned(true);
  }

  return <Box component="main" maw={1040} mx="auto" p="lg">
    <Stack gap="md">
      <Title order={2} size={15} fw={650}>Factory workflow</Title>
      <Divider/>
      <Group gap="xs" align="center" data-element="workflow-filters">
        <Select aria-label="Repository" size="sm" data={['All repositories', 'pi-chat']} value={repo}
          onChange={value => setRepo(value ?? 'All repositories')} allowDeselect={false} disabled={busy}/>
        <ActionIcon aria-label="Reload Factory queue" data-element="reload-factory-queue" variant="subtle" color="gray"
          size="input-sm" onClick={() => void reload()} loading={busy} disabled={repo === 'All repositories'}>
          <IconRefresh size={17} aria-hidden/>
        </ActionIcon>
        <Select aria-label="Status" size="sm" data={['All statuses', 'In progress', 'Queued']} value={status}
          onChange={value => setStatus(value ?? 'All statuses')} allowDeselect={false}/>
      </Group>
      {error && <Alert color="orange" role="status">Kaneo rate limit reached. Try reloading again in 30 seconds.</Alert>}
      <Stack gap="xs" aria-live="polite">
        {!runs.length && !queued.length && <Text size="sm" c="dimmed">No Factory runs yet.</Text>}
        {status !== 'Queued' && runs.map(title => <Paper key={title} withBorder p="sm"><Group justify="space-between"><Text size="sm">{title}</Text><Badge variant="light">Implementing</Badge></Group></Paper>)}
        {status !== 'In progress' && queued.map(title => <Paper key={title} withBorder p="sm"><Group justify="space-between"><Text size="sm">{title}</Text><Badge variant="light" color="gray">Queued</Badge></Group></Paper>)}
      </Stack>
    </Stack>
  </Box>;
}

createRoot(document.getElementById('root')!).render(<MantineProvider defaultColorScheme="dark" theme={theme}>
  <FactoryWorkflowMockup/>
  {import.meta.env.DEV && <Agentation className="mockup-annotation-toolbar"/>}
</MantineProvider>);
