import { Alert, Button, Group, Loader, Select, Stack, Text } from "@mantine/core";
import { IconGitBranch } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { factoryContract, type Selection } from "../contract.js";

const messages = {
  "needs-mapping": "Map this repository to a Kaneo project in Tasks first.",
  "unavailable": "Could not verify the Home setup. Check Kaneo, the GitHub origin and its push workflow, and the installed Pi pipeline.",
  "in-use": "Factory setup is busy or this repository still has work in progress.",
  "conflict": "Use a distinct GitHub repository and Kaneo project for each Factory repository.",
};

export function FactorySettings({ host, sessionId, close }: { host: PluginUIHost; sessionId: string; close(): void }) {
  const [selection, setSelection] = useState<Selection>();
  const [account, setAccount] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const { request } = host;
  useEffect(() => {
    let current = true;
    void request(client => client.plugin(factoryContract).settings({ sessionId })).then(result => {
      if (current) { setSelection(result); setAccount(result.account ?? null); }
    }, () => { if (current) setSelection({ kind: "unavailable", accounts: [] }); });
    return () => { current = false; };
  }, [sessionId, request]);

  async function save() {
    if (!account || busy) return;
    setError(undefined);
    setBusy(true);
    try {
      const result = await request(client => client.plugin(factoryContract).configure({ sessionId, account }));
      if (result.kind === "ready") close();
      else setError(messages[result.kind]);
    } catch { setError("Could not save the Factory account."); }
    finally { setBusy(false); }
  }
  if (!selection) return <Loader size="sm" aria-label="Loading Factory settings"/>;
  if (selection.kind !== "ready") return <Alert color="orange">{messages[selection.kind]}</Alert>;
  return <Stack gap="sm">
    <Group gap={6} c="dimmed"><IconGitBranch size={15}/><Text size="sm">{selection.repository} → <code>{selection.branch}</code></Text></Group>
    <Select label="Kaneo account" placeholder="Choose the TSF account" value={account} onChange={setAccount} searchable
      data={selection.accounts.map(item => ({ value: item.id, label: item.name }))}/>
    {error && <Alert color="red">{error}</Alert>}
    <Group justify="end"><Button loading={busy} disabled={!account || account === selection.account} onClick={() => { void save(); }}>Save</Button></Group>
  </Stack>;
}
