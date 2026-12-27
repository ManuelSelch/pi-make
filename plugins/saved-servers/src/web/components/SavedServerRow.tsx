import { ActionIcon, Group, Text, TextInput } from "@mantine/core";
import { IconCheck, IconPencil, IconTrash, IconX } from "@tabler/icons-react";
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export type ServerEditAction = "rename" | "delete";

export function SavedServerRow({ name, action, restoreFocus, onEdit, onCancel, onRename, onRemove, children }: {
  name: string; action?: ServerEditAction; restoreFocus: boolean;
  onEdit(action: ServerEditAction): void; onCancel(): void; onRename(name: string): void; onRemove(): void;
  children: ReactNode;
}) {
  const formId = useId();
  const [draft, setDraft] = useState(name);
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const previousAction = useRef<ServerEditAction | undefined>(undefined);

  useLayoutEffect(() => {
    if (action === "delete") deleteButton.current?.focus();
    if (restoreFocus && previousAction.current === "delete") deleteButton.current?.focus();
    if (restoreFocus && previousAction.current === "rename") renameButton.current?.focus();
    previousAction.current = action;
  }, [action, restoreFocus]);

  return <Group gap={2} wrap="nowrap">
    <div style={{ flex: 1, minWidth: 0 }}>
      {action === "rename" ? <form id={formId} onSubmit={event => {
        event.preventDefault();
        if (draft.trim()) onRename(draft);
      }}>
        <TextInput size="xs" aria-label="Server name" maxLength={64} autoFocus value={draft}
          onFocus={event => event.currentTarget.select()} onChange={event => setDraft(event.currentTarget.value)} />
      </form> : action === "delete" ? <Text size="sm" px="xs" truncate>Delete {name}?</Text> : children}
    </div>
    {action === "rename" ? <ActionIcon size={34} variant="light" aria-label="Save name"
      type="submit" form={formId} disabled={!draft.trim()}><IconCheck size={16} aria-hidden="true" /></ActionIcon> :
      action === "delete" ? <ActionIcon ref={deleteButton} size={34} variant="light" color="red"
        aria-label={`Confirm delete ${name}`} onClick={onRemove}><IconTrash size={16} aria-hidden="true" /></ActionIcon> :
        <ActionIcon ref={renameButton} size={34} variant="subtle" color="gray" aria-label={`Rename ${name}`} onClick={() => {
          setDraft(name);
          onEdit("rename");
        }}><IconPencil size={16} aria-hidden="true" /></ActionIcon>}
    {action ? <ActionIcon size={34} variant="subtle" color="gray" aria-label="Cancel" onClick={onCancel}>
      <IconX size={16} aria-hidden="true" />
    </ActionIcon> : <ActionIcon ref={deleteButton} size={34} variant="subtle" color="gray" aria-label={`Delete ${name}`} onClick={() => onEdit("delete")}>
      <IconTrash size={16} aria-hidden="true" />
    </ActionIcon>}
  </Group>;
}
