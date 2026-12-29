import { ActionIcon, Text, VisuallyHidden } from "@mantine/core";
import { useClipboard } from "@mantine/hooks";
import { IconCheck, IconCopy } from "@tabler/icons-react";

import { suggestedWorktreeName } from "../../task-worktree.js";
export { suggestedWorktreeName } from "../../task-worktree.js";

export function CopyWorktreeName({ ticketId, title }: { ticketId: string; title: string }) {
  const { copied, copy, error, reset } = useClipboard();
  const name = suggestedWorktreeName(ticketId, title);

  return <>
    <ActionIcon aria-label="Copy suggested worktree name" variant="subtle" color="gray" size={28} onClick={() => { reset(); copy(name); }}>
      {copied ? <IconCheck size={15} aria-hidden="true"/> : <IconCopy size={15} aria-hidden="true"/>}
    </ActionIcon>
    <VisuallyHidden role="status">{copied ? "Worktree name copied" : ""}</VisuallyHidden>
    {error && <Text role="alert" size="xs" c="dimmed">Couldn’t copy</Text>}
  </>;
}
