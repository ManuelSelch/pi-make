import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { nextArrowIndex } from "@manuelselch/pi-sdk/plugins";
import { Alert, Button, Divider, Group, Stack, Text, TextInput } from "@mantine/core";
import { IconCheck, IconDeviceLaptop, IconPlus, IconServer } from "@tabler/icons-react";
import type { SavedServer } from "../lib/servers-store.js";
import { SavedServerRow, type ServerEditAction } from "./SavedServerRow.js";

export type ServerEdit = { origin: string; action: ServerEditAction };

export function ServerPicker({ homeLabel, home, profiles, active, onSelect, onAdd, error, edit, onEdit, onRename, onRemove }: {
  homeLabel: string; home: boolean; profiles: SavedServer[]; active?: string;
  onSelect(origin: string | null): void; onAdd(): void; error?: string;
  edit: ServerEdit | null;
  onEdit(edit: ServerEdit | null): void;
  onRename(origin: string, name: string): void;
  onRemove(origin: string): boolean;
}) {
  const addButton = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const focusHome = home || !profiles.some(profile => profile.origin === active);
  // Returning from Add server swaps the panel without reopening Mantine's focus trap.
  useLayoutEffect(() => { picker.current?.querySelector<HTMLButtonElement>("[data-autofocus]")?.focus(); }, []);
  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const choices = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-server-choice]:not(:disabled)")];
    const current = choices.findIndex(button => button === event.target);
    if (current === -1) return;
    const next = nextArrowIndex(event.key, current, choices.length);
    if (next === undefined) return;
    event.preventDefault();
    choices[next]?.focus();
  }
  function row(name: string, origin: string | null, selected: boolean) {
    const Icon = origin ? IconServer : IconDeviceLaptop;
    return <Button key={origin ?? "home"} variant={selected ? "light" : "subtle"} color={selected ? undefined : "gray"}
      justify="start" size="compact-sm" fullWidth h={34} px="xs" fw={400}
      leftSection={<Icon size={16} aria-hidden="true" />} rightSection={selected ? <IconCheck size={15} aria-hidden="true" /> : undefined}
      styles={{ label: { flex: 1, minWidth: 0, justifyContent: "start" } }}
      data-server-choice style={{ outlineOffset: -2 }} aria-current={selected ? "true" : undefined}
      data-autofocus={selected || (origin === null && focusHome) || undefined} onClick={() => onSelect(origin)}>
      <Text component="span" size="sm" miw={0} truncate>{name}</Text>
    </Button>;
  }
  return <Stack ref={picker} gap={4} onKeyDown={moveFocus}>
    {error && <Alert color="red" role="alert">{error}</Alert>}
    <Stack gap={2} mah={280} style={{ overflowY: "auto" }} aria-label="Saved servers">
      {row(home ? homeLabel : `Back to ${homeLabel}`, null, home)}
      {profiles.map(({ origin, name }) => <SavedServerRow key={origin} name={name} action={edit?.origin === origin ? edit.action : undefined} restoreFocus={!edit}
        onEdit={action => onEdit({ origin, action })} onCancel={() => onEdit(null)} onRename={next => onRename(origin, next)}
        onRemove={() => { if (onRemove(origin)) addButton.current?.focus(); }}>
        {row(name, origin, !home && active === origin)}
      </SavedServerRow>)}
    </Stack>
    <Divider />
    <Button ref={addButton} data-server-choice style={{ outlineOffset: -2 }} justify="start" variant="subtle" color="gray" leftSection={<IconPlus size={16} />} onClick={onAdd}>Add server…</Button>
  </Stack>;
}

export function AddServerForm({ onAdd, onBack, error }: {
  onAdd(name: string, address: string): string | undefined;
  onBack(): void; error?: string;
}) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [validation, setValidation] = useState<string>();
  return <form onSubmit={event => { event.preventDefault(); setValidation(onAdd(name, address)); }} noValidate>
    <Stack gap="sm">
      {error && <Alert color="red" role="alert">{error}</Alert>}
      <TextInput label="Name" placeholder="Linux Box" required data-autofocus maxLength={64} value={name}
        onChange={event => { setName(event.currentTarget.value); setValidation(undefined); }} />
      <TextInput label="Pi Chat URL" placeholder="https://linux-box.vpn" type="url" required value={address} error={validation}
        onChange={event => { setAddress(event.currentTarget.value); setValidation(undefined); }} />
      <Group justify="end">
        <Button type="button" variant="default" onClick={onBack}>Back</Button>
        <Button type="submit" disabled={!name.trim() || !address.trim()}>Connect</Button>
      </Group>
    </Stack>
  </form>;
}
