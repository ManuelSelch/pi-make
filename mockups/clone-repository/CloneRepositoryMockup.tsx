import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ActionIcon, Alert, Button, Group, Loader, Modal, Stack, Text, Textarea, TextInput, UnstyledButton } from "@mantine/core";
import { IconArrowUp, IconChevronRight, IconCloudDownload, IconFolder, IconLayoutSidebar, IconSearch, IconServer, IconSettings } from "@tabler/icons-react";

const sample = "https://github.com/acme/field-notes.git";
const actions = [
  { id: "folder", name: "Open folder…", icon: IconFolder },
  { id: "clone", name: "Clone repository…", icon: IconCloudDownload },
] as const;
type Action = (typeof actions)[number]["id"];
type Stage = "form" | "cloning" | "opening" | "clone-error" | "open-error";

function repositoryName(input: string) {
  const value = input.trim();
  const match = /^(?:(?:https?|ssh):\/\/[^\s/?#]+\/|git@[^\s:/]+:)([^\s?#]+)$/i.exec(value);
  const name = match?.[1]?.replace(/\/$/, "").split("/").at(-1)?.replace(/\.git$/i, "");
  return name && /^[\w][\w.-]*$/.test(name) ? name : undefined;
}

function QuickOpen({ opened, close, choose }: { opened: boolean; close: () => void; choose: (action: Action) => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const filtered = actions.filter(action => action.name.toLowerCase().includes(query.replace(/^\//, "").trim().toLowerCase()));

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!filtered.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const offset = event.key === "ArrowDown" ? 1 : -1;
      setActive(current => current < 0 ? (offset > 0 ? 0 : filtered.length - 1) : (current + offset + filtered.length) % filtered.length);
    }
    if (event.key === "Enter") choose(filtered[Math.max(0, active)]!.id);
  }

  return <Modal opened={opened} onClose={close} title="Quick Open" size={584} radius="lg" centered>
    <Stack gap="xs" data-element="Quick Open actions">
      <TextInput autoFocus data-autofocus aria-label="Search actions" placeholder="Search or run an action…" leftSection={<IconSearch size={16} />}
        value={query} onChange={event => { setQuery(event.currentTarget.value); setActive(-1); }} onKeyDown={keyDown} />
      <Text size="xs" c="dimmed" px={6}>Actions</Text>
      {filtered.map((action, index) => <UnstyledButton key={action.id} className="quick-row" data-active={index === active}
        data-element={action.name} onClick={() => choose(action.id)}><action.icon size={16} /><span>{action.name}</span></UnstyledButton>)}
      {!filtered.length && <Text size="sm" c="dimmed" px={6}>No matching actions</Text>}
    </Stack>
  </Modal>;
}

function CloneDialog({ state, server, root, close, open }: { state: string | null; server: string; root: string; close: () => void; open: (name: string) => void }) {
  const [url, setUrl] = useState(sample);
  const [stage, setStage] = useState<Stage>("form");
  const [invalid, setInvalid] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const name = repositoryName(url);
  const destination = name ? root + "/" + name : undefined;
  const busy = stage === "cloning" || stage === "opening";
  const retained = stage === "open-error";
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function openSession(repo: string, simulateError: boolean) {
    setStage("opening");
    timer.current = window.setTimeout(() => {
      if (simulateError) setStage("open-error");
      else open(repo);
    }, 420);
  }

  function submit() {
    if (busy) return;
    if (!name) { setInvalid(true); return; }
    if (retained) { openSession(name, false); return; }
    const failFirstClone = state === "clone-error" && stage !== "clone-error";
    setStage("cloning");
    timer.current = window.setTimeout(() => {
      if (failFirstClone) setStage("clone-error");
      else openSession(name, state === "open-error");
    }, 1050);
  }

  return <Modal opened onClose={close} closeOnEscape={!busy} closeOnClickOutside={!busy} withCloseButton={!busy}
    title="Clone repository" size={584} radius="lg" centered>
    <form onSubmit={event => { event.preventDefault(); submit(); }}>
      <Stack gap="md" data-element="Clone repository form">
        <Group gap={8} wrap="nowrap" className="server-line" data-element="Selected server"><IconServer size={16} /> <Text size="sm" c="dimmed">Server</Text><Text size="sm" fw={600}>{server}</Text></Group>
        <TextInput data-autofocus label="Git URL" placeholder="https://github.com/owner/repository.git" value={url}
          readOnly={busy || retained} error={invalid ? "Enter an HTTPS or SSH Git URL." : undefined}
          onChange={event => { setUrl(event.currentTarget.value); setInvalid(false); }} />
        <div className="destination" data-element="Destination preview"><Text size="xs" c="dimmed" fw={600}>Destination</Text>
          <Text size="sm" ff="monospace">{destination ?? root + "/"}</Text></div>
        {busy && <Group gap={9} role="status" data-element="Clone progress"><Loader size={16} /><Text size="sm">{stage === "cloning" ? "Cloning repository…" : "Opening session…"}</Text></Group>}
        {stage === "clone-error" && <Alert role="alert" color="red" title="Couldn’t clone repository" data-element="Clone error">
          Check the URL and Git access on {server}, then try again.</Alert>}
        {retained && <Alert role="alert" color="orange" title="Repository cloned, but the session didn’t open" data-element="Open error">
          The checkout is saved at {destination}. Retry to open it without cloning again.</Alert>}
        <Group justify="flex-end" gap="xs" wrap="wrap">
          <Button type="button" variant="default" onClick={close} disabled={busy}>{retained ? "Close" : "Cancel"}</Button>
          <Button type="submit" disabled={busy}>{retained ? "Retry opening" : stage === "clone-error" ? "Retry clone" : "Clone and open"}</Button>
        </Group>
      </Stack>
    </form>
  </Modal>;
}

export function CloneRepositoryMockup({ state, local }: { state: string | null; local: boolean }) {
  const server = local ? "This Mac" : "Homelab";
  const root = local ? "~/Developer" : "~/repos";
  const [dialog, setDialog] = useState<"quick" | Action>();
  const [project, setProject] = useState<string>();
  const [folder, setFolder] = useState(`${root}/notes-api`);
  const [sidebar, setSidebar] = useState(true);
  const quickButton = useRef<HTMLButtonElement>(null);

  function open(name: string) {
    setProject(name);
    setDialog(undefined);
  }

  useEffect(() => {
    const listener = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setDialog(current => current === "quick" ? undefined : current ?? "quick");
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  return <div className="workspace">
    <header className="topbar">
      <ActionIcon aria-label="Toggle sidebar" aria-expanded={sidebar} onClick={() => setSidebar(!sidebar)} variant="subtle" color="gray"><IconLayoutSidebar size={17} /></ActionIcon>
      <span className="crumb">{project ?? "Home"}</span>
      <Group gap={6} className="server-indicator" wrap="nowrap"><IconServer size={15} /><span>{server}</span></Group>
      <ActionIcon ref={quickButton} aria-label="Quick Open" onClick={() => setDialog("quick")} variant="subtle" color="gray" data-element="Quick Open button"><IconSearch size={18} /></ActionIcon>
    </header>
    <div className="body">
      {sidebar && <aside className="sidebar" aria-label="Projects" data-element="Projects sidebar">
        <Text size="xs" c="dimmed" fw={600} className="section-label">Projects</Text>
        {project ? <><div className="project-row"><IconChevronRight size={14} className="expanded" /><IconFolder size={16} /><Text size="sm" truncate>{project}</Text></div>
          <Text size="sm" c="dimmed" className="session-row">New session</Text></> : <Text size="sm" c="dimmed" mt={10}>No projects yet</Text>}
        <IconSettings className="sidebar-settings" size={17} aria-hidden="true" />
      </aside>}
      <main className="canvas">
        {!project ? <div className="home"><h1>Home</h1><Button variant="default" leftSection={<IconSearch size={16} />} onClick={() => setDialog("quick")}>Quick Open</Button></div>
          : <div className="session" data-element="New session"><div className="session-heading"><h1>New session</h1><Text size="sm" c="dimmed">{root}/{project}</Text></div>
            <div className="composer"><Textarea aria-label="Message preview" placeholder="Ask anything…" minRows={2} variant="unstyled" />
              <ActionIcon variant="default" aria-label="Send unavailable in mockup" disabled><IconArrowUp size={16} /></ActionIcon></div></div>}
      </main>
    </div>
    {dialog === "quick" && <QuickOpen opened close={() => { setDialog(undefined); quickButton.current?.focus(); }} choose={setDialog} />}
    {dialog === "clone" && <CloneDialog state={state} server={server} root={root} close={() => setDialog(undefined)} open={open} />}
    <Modal opened={dialog === "folder"} onClose={() => setDialog(undefined)} title="Open server folder" size={584} radius="lg" centered>
      <form onSubmit={event => { event.preventDefault(); const name = folder.trim().replace(/\/$/, "").split("/").at(-1); if (name) open(name); }}>
        <Stack gap="md"><TextInput label="Folder" value={folder} onChange={event => setFolder(event.currentTarget.value)} />
          <Group justify="flex-end"><Button type="submit" disabled={!folder.trim()}>Open folder</Button></Group></Stack>
      </form>
    </Modal>
  </div>;
}
