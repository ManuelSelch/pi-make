import { Group, Modal, Text } from "@mantine/core";
import type { PluginSidePanelProps, PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import type { ReactNode } from "react";
import { ReviewContainer } from "../../../ReviewContainer.js";

interface Props {
  host: PluginUIHost; opened: boolean; onClose: () => void;
  RefreshAction: PluginSidePanelProps<ReactNode>["RefreshAction"];
}

export function WorktreeReviewDialog({ host, opened, onClose, RefreshAction }: Props) {
  const sessionId = host.activeSessionId;
  return <Modal.Stack key={sessionId}>
    <Modal opened={opened} onClose={onClose} stackId="worktree-review" title="Worktree review" centered size="lg" keepMounted>
      {sessionId ? <ReviewContainer host={host} sessionId={sessionId} consentStackId="worktree-consent" toolbar={{
        active: opened, RefreshAction,
        renderToolbar: actions => <Group justify="flex-end" role="group" aria-label="Worktree review toolbar">{actions}</Group>,
      }} /> : <Text size="sm" c="dimmed">Open a worktree session to scan its follow-ups.</Text>}
    </Modal>
  </Modal.Stack>;
}
