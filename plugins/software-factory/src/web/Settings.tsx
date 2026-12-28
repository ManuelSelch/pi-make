import { ActionIcon, Alert, Button, Group, Loader, Paper, Select, Stack, Text } from "@mantine/core";
import { IconGitBranch, IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { factoryContract, type RepositorySettings, type Selection } from "../contract.js";

const messages = {
  "needs-mapping": "Map a repository to a Kaneo project in Tasks first.",
  "unavailable": "Factory setup is unavailable on Home. Reopen settings to try again. If it persists, check the Home server logs.",
  "in-use": "Factory setup is busy or this repository still has work in progress.",
  "conflict": "Use a distinct GitHub repository and Kaneo project for each Factory repository.",
  "kaneo-unavailable": "Could not verify the Kaneo project. Check that the mapped project opens in Tasks, that the Home account can read workspace members, and that the project has the required Factory workflow columns.",
  "account-unavailable": "The selected worker account is no longer available. Reopen setup and choose a current workspace member other than the reviewer.",
  "invalid-checkout": "Factory could not use the primary Git checkout. Check that the repository exists on Home and is mapped in Tasks.",
  "invalid-origin": "Factory needs a GitHub remote named origin that points to the same repository for fetch and push.",
  "origin-unreachable": "Home could not read or fetch the GitHub origin. Check its network access, Git credentials, and checkout permissions, then reopen setup to retry.",
  "default-branch-unavailable": "Could not identify the GitHub default branch. Check that the repository has a pushed default branch.",
  "missing-workflow": (branch: string) => `No GitHub Actions push workflow found on ${branch}. Add one under .github/workflows on that branch.`,
  "ambiguous-workflow": (branch: string) => `Multiple GitHub Actions push workflows match ${branch}. Factory needs exactly one eligible workflow.`,
  "unsupported-workflow": (branch: string) => `Factory could not verify the push workflow on ${branch}. Check the workflow YAML and use an explicit branch trigger without path filters.`,
  "pipeline-unavailable": "Factory could not find the Pi pipeline extension on Home. Install it in the Pi agent directory, then retry Save.",
  "save-failed": "Home could not write the Factory settings. Check the Pi agent directory permissions and available disk space, then retry Save.",
};

function setupMessage(result: Selection) {
  if (result.kind === "ready") return "";
  const message = messages[result.kind];
  return typeof message === "function" ? message(result.branch ? `\u201c${result.branch}\u201d` : "the default branch") : message;
}

type Editor = { kind: "add" | "edit"; repositoryId?: string };
type Request = PluginUIHost["request"];

function RepositoryForm({ request, repositoryId, cancel, saved, setSaving }: { request: Request; repositoryId: string; cancel(): void; saved(): void; setSaving(value: boolean): void }) {
  const [selection, setSelection] = useState<Selection>();
  const [account, setAccount] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    let current = true;
    void request(client => client.plugin(factoryContract).settings({ repositoryId })).then(result => {
      if (current) { setSelection(result); setAccount(result.account ?? null); }
    }, () => { if (current) setSelection({ kind: "unavailable", accounts: [] }); });
    return () => { current = false; };
  }, [repositoryId, request]);

  async function save() {
    if (!account || busy) return;
    setError(undefined);
    setBusy(true);
    setSaving(true);
    try {
      const result = await request(client => client.plugin(factoryContract).configure({ repositoryId, account }));
      if (result.kind === "ready") saved();
      else setError(setupMessage(result));
    } catch { setError("Could not confirm the save with Home. Check the Factory repository list before trying again."); }
    finally { setBusy(false); setSaving(false); }
  }
  return <form onSubmit={event => { event.preventDefault(); void save(); }}><Stack gap="sm">
    {!selection ? <Loader size="sm" aria-label="Checking repository"/> : selection.kind !== "ready" ? <Alert color="orange" role="alert">{setupMessage(selection)}</Alert> : <>
      <Group gap={6} c="dimmed"><IconGitBranch size={15} aria-hidden/><Text size="sm">{selection.repository} → <code>{selection.branch}</code></Text></Group>
      <Text size="xs" c="dimmed">Kaneo project: {selection.project}</Text>
      <Select label="Kaneo account" placeholder="Choose the worker account" value={account} onChange={setAccount} searchable disabled={busy}
        data={selection.accounts.map(item => ({ value: item.id, label: item.name }))}/>
      {!selection.accounts.length && <Text size="sm" c="dimmed">No worker accounts are available in this Kaneo workspace.</Text>}
    </>}
    {error && <Alert color="red" role="alert">{error}</Alert>}
    <Group justify="end" gap="xs"><Button variant="default" onClick={cancel} disabled={busy}>Cancel</Button>
      <Button type="submit" loading={busy} disabled={selection?.kind !== "ready" || !account || account === selection.account}>Save</Button></Group>
  </Stack></form>;
}

export function FactorySettings({ host }: { host: PluginUIHost }) {
  const { request } = host;
  const [snapshot, setSnapshot] = useState<RepositorySettings>();
  const [editor, setEditor] = useState<Editor>();
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(value => value + 1), []);

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = await request(client => client.plugin(factoryContract)["repository-settings"]({}));
        if (!current) return;
        setSnapshot(result);
        if (result.configured.some(repo => repo.state === "busy")) timer = setTimeout(() => { void load(); }, 5_000);
      } catch {
        if (current) setSnapshot(old => ({ status: "unavailable", mappingsAvailable: false, configured: old?.configured ?? [], mapped: [] }));
      }
    }
    void load();
    return () => { current = false; clearTimeout(timer); };
  }, [request, version]);

  async function remove(repo: RepositorySettings["configured"][number]) {
    if (removing || editor || repo.state !== "idle") return;
    setRemoving(repo.repositoryId);
    setNotice(undefined);
    setError(undefined);
    try {
      const result = await request(client => client.plugin(factoryContract)["remove-repository"]({ repositoryId: repo.repositoryId }));
      if (result === "removed") {
        setSnapshot(old => old && { ...old, configured: old.configured.filter(entry => entry.repositoryId !== repo.repositoryId) });
        setNotice(`${repo.repository} removed from Factory.`);
      } else setError(result === "in-use" ? messages["in-use"] : "Could not remove this repository from Factory.");
    } catch { setError("Could not remove this repository from Factory."); }
    finally { setRemoving(undefined); refresh(); }
  }

  function open(next: Editor) { setNotice(undefined); setError(undefined); setEditor(next); }
  if (!snapshot) return <Loader size="sm" aria-label="Loading Factory repositories"/>;
  return <Stack gap="md">
    <Group justify="space-between" gap="xs"><Text fw={650}>Repositories</Text>
      {!editor && <Button variant="light" size="compact-sm" leftSection={<IconPlus size={14}/>} disabled={!!removing || snapshot.status !== "ready"} onClick={() => open({ kind: "add" })}>Add repository</Button>}
    </Group>
    {snapshot.status !== "ready" && <Alert color="orange">Factory repository settings are unavailable. <Button variant="subtle" size="compact-xs" onClick={refresh}>Retry</Button></Alert>}
    {snapshot.status === "ready" && !snapshot.configured.length && !editor && <Text size="sm" c="dimmed">No repositories enabled.</Text>}
    {!!snapshot.configured.length && <Paper withBorder>
      {snapshot.configured.map(repo => <Group key={repo.repositoryId} px="sm" py="xs" gap="xs" wrap="nowrap" className="border-b border-[var(--mantine-color-default-border)] last:border-0">
        <IconGitBranch size={16} aria-hidden/>
        <Stack gap={2} style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
          <Text size="sm" fw={600}>{repo.repository}</Text>
          <Text size="xs" c="dimmed">{repo.project} / {repo.account}{repo.state === "busy" ? " / Work in progress" : repo.state === "unavailable" ? " / Unavailable" : ""}</Text>
        </Stack>
        <Group gap={2} wrap="nowrap">
          <ActionIcon variant="subtle" color="gray" aria-label={`Edit ${repo.repository}`} disabled={!!editor || !!removing || repo.state === "busy" || snapshot.status !== "ready"} onClick={() => open({ kind: "edit", repositoryId: repo.repositoryId })}><IconPencil size={16}/></ActionIcon>
          <ActionIcon variant="subtle" color="gray" aria-label={`Remove ${repo.repository} from Factory`} loading={removing === repo.repositoryId}
            disabled={!!editor || !!removing || repo.state !== "idle" || snapshot.status !== "ready"} onClick={() => { void remove(repo); }}><IconTrash size={16}/></ActionIcon>
        </Group>
      </Group>)}
    </Paper>}
    {notice && <Text role="status" c="dimmed" size="sm">{notice}</Text>}
    {error && <Alert color="red" role="alert">{error}</Alert>}
    {editor?.kind === "add" && <>
      <Select label="Mapped repository" placeholder="Choose a repository" data={snapshot.mapped.map(repo => ({ value: repo.repositoryId, label: repo.label }))}
        value={editor.repositoryId ?? null} onChange={repositoryId => setEditor({ kind: "add", repositoryId: repositoryId ?? undefined })} searchable disabled={saving || !snapshot.mapped.length}/>
      {!snapshot.mapped.length && <Alert color="orange">{!snapshot.mappingsAvailable ? "Could not load mapped repositories from Tasks." : snapshot.configured.length ? "No other mapped repositories." : messages["needs-mapping"]}</Alert>}
      {!editor.repositoryId && <Group justify="end"><Button variant="default" onClick={() => setEditor(undefined)}>Cancel</Button></Group>}
    </>}
    {editor?.repositoryId && <RepositoryForm key={editor.repositoryId} request={request} repositoryId={editor.repositoryId} setSaving={setSaving} cancel={() => setEditor(undefined)} saved={() => { setEditor(undefined); refresh(); }}/>}
  </Stack>;
}
