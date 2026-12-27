import { Alert, Box, Button, Group, Loader, Modal, Stack, Text, TextInput } from "@mantine/core";
import { IconServer } from "@tabler/icons-react";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { useRepositoryClone } from "../hooks/use-repository-clone.js";

type Props = ReturnType<PluginUIHost["useOverlayFocus"]> & {
  host: PluginUIHost;
  opened: boolean;
  close(): void;
};

function serverLabel({ serverEndpoint, workspaceConnection }: PluginUIHost) {
  if (serverEndpoint === workspaceConnection?.homeEndpoint && workspaceConnection) return workspaceConnection.homeLabel;
  return serverEndpoint ? new URL(serverEndpoint).host : "Current server";
}

export function CloneRepositoryDialog({ host, opened, close, ...focus }: Props) {
  const clone = useRepositoryClone(host, opened, close);
  const busy = clone.progress !== undefined;
  return <Modal {...focus} opened={opened} onClose={clone.dismiss} title="Clone repository" size={584} radius="lg" centered
    withCloseButton={!busy} closeOnEscape={!busy} closeOnClickOutside={!busy} closeButtonProps={{ "aria-label": "Close" }}>
    <form onSubmit={event => { event.preventDefault(); void clone.submit(); }}>
      <Stack gap="md">
        <Group gap={8} wrap="nowrap"><IconServer size={16} aria-hidden="true" />
          <Text size="sm" c="dimmed">Server</Text><Text size="sm" fw={600}>{serverLabel(host)}</Text>
        </Group>
        <TextInput data-autofocus label="Git URL" placeholder="https://github.com/owner/repository.git" value={clone.url}
          maxLength={2048} readOnly={busy || !!clone.checkout}
          error={clone.invalidUrl ? "Enter an HTTPS or SSH Git URL without embedded credentials." : undefined}
          onChange={event => clone.updateUrl(event.currentTarget.value)} />
        <Box p={8} style={{ border: "1px solid var(--mantine-color-default-border)", borderRadius: "var(--mantine-radius-sm)" }}>
          <Text size="xs" c="dimmed" fw={600}>Destination</Text>
          <Text size="sm" ff="monospace" style={{ overflowWrap: "anywhere" }}>{clone.destination ?? "—"}</Text>
        </Box>
        {!host.connected && <Text size="sm" role="status">Waiting for the selected server…</Text>}
        {clone.locationError && !clone.destination && <Alert color="red" role="alert" title="Couldn’t load the destination">
          <Button size="compact-sm" variant="subtle" disabled={!host.connected} onClick={clone.reloadLocation}>Retry</Button>
        </Alert>}
        {busy && <Group gap={9} role="status"><Loader size={16} />
          <Text size="sm">{clone.progress === "cloning" ? "Cloning repository…" : "Opening session…"}</Text>
        </Group>}
        {clone.error && <Alert role="alert" color={clone.checkout ? "orange" : "red"}
          title={clone.checkout ? "Repository cloned, but the session didn’t open" : "Couldn’t complete the clone"}>{clone.error}</Alert>}
        <Group justify="flex-end" gap="xs">
          <Button type="button" variant="default" disabled={busy} onClick={clone.dismiss}>{clone.checkout ? "Close" : "Cancel"}</Button>
          <Button type="submit" disabled={busy || !clone.canSubmit}>
            {clone.checkout ? "Retry opening" : clone.error ? "Retry clone" : "Clone and open"}
          </Button>
        </Group>
      </Stack>
    </form>
  </Modal>;
}
