import { useState } from "react";
import { ActionIcon, Button, Divider, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { IconCheck, IconDeviceLaptop, IconPencil, IconPlus, IconServer, IconTrash, IconX } from "@tabler/icons-react";

type Server = { origin: string; name: string };
type Edit = { origin: string; action: "rename" | "delete" };
const initialServers = [
  { origin: "https://studio.example", name: "Studio" },
  { origin: "https://build-box.example", name: "Build Box" },
];

export function ServerPickerMockup({ empty }: { empty: boolean }) {
  const [profiles, setProfiles] = useState<Server[]>(empty ? [] : initialServers);
  const [active, setActive] = useState<string | null>(null);
  const [panel, setPanel] = useState<"picker" | "add" | null>("picker");
  const [edit, setEdit] = useState<Edit | null>(null);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState("");

  function select(origin: string | null) {
    setActive(origin);
    setEdit(null);
    setPanel(null);
  }

  function serverButton(label: string, origin: string | null) {
    const selected = origin === active;
    const Icon = origin ? IconServer : IconDeviceLaptop;
    return <Button variant={selected ? "light" : "subtle"} color={selected ? undefined : "gray"}
      justify="start" size="compact-sm" fullWidth h={34} px="xs" fw={400}
      leftSection={<Icon size={16} aria-hidden="true" />} rightSection={selected && <IconCheck size={15} aria-hidden="true" />}
      styles={{ label: { flex: 1, minWidth: 0, justifyContent: "start" } }} aria-current={selected || undefined}
      onClick={() => select(origin)}>
      <Text component="span" size="sm" miw={0} truncate>{label}</Text>
    </Button>;
  }

  return <main className="preview-stage">
    <Button variant="default" onClick={() => setPanel("picker")}>Switch server…</Button>
    <Modal opened={panel !== null} centered title={panel === "add" ? "Add server" : "Switch server"}
      closeOnEscape={!edit} onClose={() => { setEdit(null); setPanel(null); }}>
      {panel === "add" ? <form onSubmit={event => {
        event.preventDefault();
        const origin = new URL(address).origin;
        if (profiles.some(profile => profile.origin === origin)) return setError("This server is already saved.");
        setProfiles([...profiles, { origin, name: name.trim() }]);
        select(origin);
      }}>
        <Stack gap="sm">
          <TextInput label="Name" placeholder="Linux Box" required data-autofocus maxLength={64} value={name} onChange={event => setName(event.currentTarget.value)} />
          <TextInput label="Pi Chat URL" placeholder="https://linux-box.example" required type="url" pattern="https?://.+" value={address} error={error}
            onChange={event => { setAddress(event.currentTarget.value); setError(""); }} />
          <Group justify="end">
            <Button type="button" variant="default" onClick={() => setPanel("picker")}>Back</Button>
            <Button type="submit" disabled={!name.trim() || !address.trim()}>Connect</Button>
          </Group>
        </Stack>
      </form> : <Stack gap={4} data-element="switch-server-picker">
        <Stack gap={2} mah={280} style={{ overflowY: "auto" }}>
          {serverButton(active ? "Back to This Mac" : "This Mac", null)}
          {profiles.map(profile => {
            const action = edit?.origin === profile.origin ? edit.action : null;
            const cancel = <ActionIcon variant="subtle" color="gray" size={34} aria-label="Cancel" onClick={() => setEdit(null)}><IconX size={16} /></ActionIcon>;
            return <Group key={profile.origin} className="server-row" gap={2} wrap="nowrap" data-element="saved-server-row"
              onKeyDown={event => { if (action && event.key === "Escape") setEdit(null); }}>
              {action === "rename" ? <form id="rename-server" onSubmit={event => {
                event.preventDefault();
                if (!name.trim()) return;
                setProfiles(profiles.map(item => item.origin === profile.origin ? { ...item, name: name.trim() } : item));
                setEdit(null);
              }}>
                <TextInput size="xs" autoFocus aria-label="Server name" maxLength={64} value={name}
                  onFocus={event => event.currentTarget.select()} onChange={event => setName(event.currentTarget.value)} />
              </form> : action === "delete" ? <Text size="sm" px="xs" truncate>Delete {profile.name}?</Text> : serverButton(profile.name, profile.origin)}
              {action === "rename" ? <>
                <ActionIcon type="submit" form="rename-server" variant="light" size={34} disabled={!name.trim()} aria-label="Save name"><IconCheck size={16} /></ActionIcon>
                {cancel}
              </> : action === "delete" ? <>
                <ActionIcon variant="light" color="red" size={34} aria-label={`Confirm delete ${profile.name}`} autoFocus onClick={() => {
                  setProfiles(profiles.filter(item => item.origin !== profile.origin));
                  setEdit(null);
                }}><IconTrash size={16} /></ActionIcon>
                {cancel}
              </> : <>
                <ActionIcon variant="subtle" color="gray" size={34} aria-label={`Rename ${profile.name}`} onClick={() => {
                  setName(profile.name);
                  setEdit({ origin: profile.origin, action: "rename" });
                }}><IconPencil size={16} /></ActionIcon>
                <ActionIcon variant="subtle" color="gray" size={34} aria-label={`Delete ${profile.name}`} onClick={() => setEdit({ origin: profile.origin, action: "delete" })}><IconTrash size={16} /></ActionIcon>
              </>}
            </Group>;
          })}
        </Stack>
        <Divider />
        <Button justify="start" variant="subtle" color="gray" leftSection={<IconPlus size={16} />} onClick={() => {
          setEdit(null);
          setName("");
          setAddress("");
          setError("");
          setPanel("add");
        }}>Add server…</Button>
      </Stack>}
    </Modal>
  </main>;
}
