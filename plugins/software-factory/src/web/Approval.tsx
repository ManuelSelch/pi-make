import { Alert, Button, Group, Loader, Modal, Paper, Stack, Text, Textarea } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { factoryContract, type Review, type RunScope } from "../contract.js";

function Patch({ patch }: { patch: string }) {
  return <Paper p="xs" withBorder aria-label="Candidate diff">
    <pre className="m-0 max-h-[45vh] overflow-auto text-xs">{patch.split("\n").map((line, index) => {
      const color = line.startsWith("+") && !line.startsWith("+++") ? "var(--mantine-color-teal-light-color)" :
        line.startsWith("-") && !line.startsWith("---") ? "var(--mantine-color-red-light-color)" : undefined;
      return <span key={index} style={{ color }}>{line}{"\n"}</span>;
    })}</pre>
  </Paper>;
}

export function Approval({ host, scope, repository, id, close, refresh }: { host: PluginUIHost; scope: RunScope; repository?: string; id: string; close(): void; refresh(): void }) {
  const sessionId = "sessionId" in scope ? scope.sessionId : undefined;
  const repositoryId = "repositoryId" in scope ? scope.repositoryId : undefined;
  const [review, setReview] = useState<Review | null>();
  const [requestChanges, setRequestChanges] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const { request } = host;
  useEffect(() => {
    let current = true;
    const target = repositoryId !== undefined ? { repositoryId } : { sessionId: sessionId! };
    void request(client => client.plugin(factoryContract).review({ ...target, id })).then(value => {
      if (current) { setReview(value); if (!value) refresh(); }
    }, () => { if (current) setReview(null); });
    return () => { current = false; };
  }, [repositoryId, sessionId, id, request, refresh]);

  async function submit(approve: boolean) {
    if (busy || !review || (!approve && !feedback.trim())) return;
    setBusy(true);
    try {
      const accepted = await request(client => {
        const rpc = client.plugin(factoryContract);
        const input = { ...scope, id, revision: review.revision };
        return approve ? rpc.approve(input) : rpc["request-changes"]({ ...input, feedback });
      });
      if (accepted) close();
      else setReview(null);
      refresh();
    } catch { setReview(null); }
    finally { setBusy(false); }
  }
  return <Modal opened centered size="lg" title="Review Factory Run" onClose={close}>
    {review === undefined ? <Loader size="sm" aria-label="Loading candidate"/> : !review ?
      <Alert color="orange" title="Candidate no longer available">No push was approved here. Check the Factory board for the current candidate.</Alert> :
      <Stack gap="sm">
        <Group gap="xs" wrap="wrap" aria-label="Candidate and target">
          <Text size="xs" c="dimmed">{review.ticket}</Text>{repository && <Text size="xs">{repository}</Text>}
          <Text size="xs" ff="monospace" title={review.sha}>{review.sha.slice(0, 10)} → {review.target}</Text>
          <Text size="xs" ff="monospace" title={review.base}>Base {review.base.slice(0, 10)}</Text>
          <Group gap={4} c="teal"><IconCheck size={14}/><Text size="xs">Local checks passed</Text></Group>
        </Group>
        <Text size="sm">Approve this run once. Same-scope updates can be published after verification without another approval.</Text>
        <Patch patch={review.patch}/>
        {requestChanges ? <form onSubmit={event => { event.preventDefault(); void submit(false); }}>
          <Textarea label="Feedback for the agent" value={feedback} onChange={event => setFeedback(event.currentTarget.value)} maxLength={10000} autosize minRows={2}/>
          <Group justify="end" mt="sm"><Button variant="default" disabled={busy} onClick={() => setRequestChanges(false)}>Back</Button><Button type="submit" disabled={!feedback.trim()} loading={busy}>Send feedback</Button></Group>
        </form> : <Group justify="end" gap="xs"><Button variant="default" disabled={busy} onClick={() => setRequestChanges(true)}>Request changes</Button><Button loading={busy} onClick={() => { void submit(true); }}>Approve run</Button></Group>}
      </Stack>}
  </Modal>;
}
