import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Loader, Stack, Text } from "@mantine/core";
import type { PluginSidePanelProps, PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { reviewContract, type Card, type Preview } from "../contract.js";
import { ConsentDialog } from "./ConsentDialog.js";
import { ReviewQueue } from "./ReviewQueue.js";

interface Props { host: PluginUIHost; sessionId: string; toolbar: PluginSidePanelProps<ReactNode>; consentStackId?: string }
const waiting = "The review batch status is unavailable. Reconnect before scanning again.";

export function ReviewContainer({ host, sessionId, toolbar, consentStackId }: Props) {
  const { request, connected } = host;
  const active = toolbar.active !== false;
  const [preview, setPreview] = useState<Preview | null>(null);
  const prepared = useRef<Preview | null>(null);
  const approving = useRef(false);
  const visible = useRef(active);
  visible.current = active;
  const focus = host.useOverlayFocus(active && preview !== null);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [resultId, setResultId] = useState<string>();
  const [jobId, setJob] = useState<string | null>(null);
  const [busy, setBusy] = useState<"scan" | "approve" | null>(null);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const latest = useRef(request);
  latest.current = request;
  const epoch = useRef(0);
  const invalidate = useCallback(() => { epoch.current++; }, []);
  const cancelBatch = useCallback((batch: Preview) => {
    if (!batch.jobId) return;
    const jobId = batch.jobId;
    void latest.current(client => client.plugin(reviewContract).cancel({ sessionId, jobId })).catch(() => undefined);
  }, [sessionId]);
  const dismissPreview = useCallback(() => {
    if (prepared.current) cancelBatch(prepared.current);
    prepared.current = null;
    setPreview(null);
    setError("");
  }, [cancelBatch]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      invalidate();
      if (prepared.current && !approving.current) cancelBatch(prepared.current);
      prepared.current = null;
    };
  }, [cancelBatch, invalidate]);

  useEffect(() => {
    if (active) return;
    invalidate();
    if (!approving.current) dismissPreview();
  }, [active, dismissPreview, invalidate]);

  useEffect(() => {
    if (!jobId || !connected) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (!jobId) return;
      try {
        const response = await latest.current(client => client.plugin(reviewContract).status({ sessionId, jobId }));
        if (!active) return;
        if (!response.ok) { setError(response.message); setJob(null); return; }
        if (response.value.status === "running") { timer = setTimeout(() => { void poll(); }, 950); return; }
        if (response.value.status === "failed") setError(response.value.message);
        else { setCards(response.value.cards); setResultId(jobId); setError(""); }
        setJob(null);
      } catch {
        if (active) {
          setError(waiting);
          timer = setTimeout(() => { void poll(); }, 1800);
        }
      }
    }
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [jobId, connected, sessionId]);

  async function scan() {
    if (!active || busy || jobId || preview || !connected) return;
    setError("");
    setBusy("scan");
    const revision = ++epoch.current;
    try {
      const response = await request(client => client.plugin(reviewContract).prepare({ sessionId }));
      if (!mounted.current || !visible.current || revision !== epoch.current) {
        if (response.ok) cancelBatch(response.value);
        return;
      }
      if (!response.ok) { setError(response.message); return; }
      if (response.value.jobId) {
        prepared.current = response.value;
        setPreview(response.value);
      } else setCards([]);
    } catch { if (mounted.current && revision === epoch.current) setError("Unable to scan local session history."); }
    finally { if (mounted.current) setBusy(null); }
  }

  async function approve() {
    if (!active || !preview?.jobId || busy || !connected) return;
    const id = preview.jobId;
    approving.current = true;
    setBusy("approve");
    setError("");
    try {
      const response = await request(client => client.plugin(reviewContract).approve({ sessionId, jobId: id }));
      if (!response.ok) {
        if (!mounted.current) cancelBatch(preview);
        else if (!visible.current) dismissPreview();
        else setError(response.message);
        return;
      }
      if (!mounted.current) return;
      prepared.current = null;
      setPreview(null);
      setJob(id);
    } catch {
      // The server might have accepted approval before disconnecting. Poll the same job; do not retry the send.
      prepared.current = null;
      if (mounted.current) { setPreview(null); setJob(id); setError(waiting); }
    } finally {
      approving.current = false;
      if (mounted.current) setBusy(null);
    }
  }

  return <>
    {toolbar.renderToolbar(<toolbar.RefreshAction label="Scan worktree" disabled={!connected || !!preview || !!jobId || !!busy}
      state={jobId || busy ? "loading" : error ? "error" : "idle"} onRefresh={() => { void scan(); }} />)}
    <Stack p="sm" gap="sm" style={{ minWidth: 0, overflowY: "auto" }}>
      {jobId && <Text size="sm" role="status"><Loader size="xs" mr="xs" /> {connected ? "Ranking replies and drafting explanations…" : "Waiting to reconnect…"}</Text>}
      {error && !preview && <Text c="red" size="sm" role="alert">{error}</Text>}
      {cards?.length ? <ReviewQueue key={resultId} cards={cards} />
        : !jobId && <Stack align="flex-start" gap="xs">
          <Text size="sm" c="dimmed">{cards ? "No follow-ups to review." : "Scan the current worktree for follow-ups."}</Text>
          <Button size="compact-sm" variant="default" disabled={!connected || !!preview || !!busy}
            onClick={() => { void scan(); }}>Scan worktree</Button>
        </Stack>}
    </Stack>
    <ConsentDialog preview={active ? preview : null} stackId={consentStackId} busy={busy === "approve"} connected={connected} error={error}
      onExit={focus.onExitTransitionEnd} onApprove={() => { void approve(); }} onCancel={() => {
        if (!approving.current) dismissPreview();
      }} />
  </>;
}
