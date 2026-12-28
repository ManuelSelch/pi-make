import { Alert, Button, Group, Modal, Paper, ScrollArea, Stack, Text, Title } from "@mantine/core";
import type { Consent } from "../../../../insights-contract.js";
import { EvidenceRows } from "./EvidenceRows.js";

interface Props {
  preview: Consent | null; approving: boolean; connected: boolean; error?: string;
  onApprove: () => void; onClose: () => void; onExit: () => void;
}

export function EpisodeConsent({ preview, approving, connected, error, onApprove, onClose, onExit }: Props) {
  const canSend = !!(preview?.id && preview.model && preview.episodes.length);
  return <Modal opened={!!preview} onClose={onClose} onExitTransitionEnd={onExit} returnFocus={false} centered size="lg"
    title="Review before sending" closeButtonProps={{ "aria-label": "Close consent" }}
    closeOnEscape={!approving} closeOnClickOutside={!approving} withCloseButton={!approving}>
    {preview && <Stack gap="sm">
      {canSend && preview.model ? <>
        <Stack component="dl" gap={3} m={0}>
          {[["Provider", preview.model.provider], ["Model", preview.model.model], ["Rubric", preview.model.rubric]].map(([label, value]) =>
            <Group key={label} gap="xs" align="baseline"><Text component="dt" size="sm" fw={600}>{label}</Text><Text component="dd" m={0} size="sm" className="wrap-anywhere">{value}</Text></Group>)}
        </Stack>
        <Text size="sm">Approve to send only the bounded excerpts below for {preview.episodes.length} {preview.episodes.length === 1 ? "episode" : "episodes"}. Excerpts are unredacted.</Text>
        <ScrollArea.Autosize mah="45vh" type="auto" offsetScrollbars aria-label="Exact outgoing excerpts">
          <Stack gap="xs">
            {preview.episodes.map(episode => <Paper key={episode.id} withBorder p="sm" component="section">
              <Title order={3} size="sm">{episode.title}</Title>
              <Text c="dimmed" size="xs" mb="xs">{episode.project.label} / {episode.date}</Text>
              <EvidenceRows rows={episode.evidence} />
            </Paper>)}
          </Stack>
        </ScrollArea.Autosize>
      </> : <Text size="sm">{preview.id ? "No complete batch is available. Nothing will be sent." : "No new episodes to send."}</Text>}
      {preview.reused > 0 && <Text size="sm" c="dimmed">{preview.reused} completed {preview.reused === 1 ? "episode is" : "episodes are"} reusable and won’t be resent.</Text>}
      {error && <Alert color="red" role="alert">{error}</Alert>}
      <Group justify="flex-end">
        <Button size="xs" variant="default" onClick={onClose} disabled={approving}>{preview.id ? "Cancel" : "Done"}</Button>
        {canSend && <Button size="xs" onClick={onApprove} loading={approving} disabled={!connected}>Approve review</Button>}
      </Group>
    </Stack>}
  </Modal>;
}
