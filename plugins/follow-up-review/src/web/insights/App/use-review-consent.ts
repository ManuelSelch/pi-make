import { useEffect, useRef, useState } from "react";
import type { Consent, InsightsHandlers, ReviewJob } from "../../../insights-contract.js";

interface Approval { project: string | null; job: ReviewJob | null }

export function useReviewConsent(rpc: InsightsHandlers, project: string | null, active: boolean, connected: boolean) {
  const latest = useRef(rpc);
  latest.current = rpc;
  const [preview, setPreview] = useState<Consent | null>(null);
  const [busy, setBusy] = useState<"prepare" | "approve" | null>(null);
  const [error, setError] = useState<string>();
  const [approval, setApproval] = useState<Approval>();
  const [revision, setRevision] = useState(0);
  const current = useRef<Consent | null>(null);
  const pending = useRef<"prepare" | "approve" | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const visible = useRef(active);
  visible.current = active;

  function release(batch: Consent | null) {
    if (!batch?.id) return;
    void latest.current.cancel({ id: batch.id }).catch(() => undefined);
  }

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (active) return;
    setPreview(null);
    if (pending.current !== "approve") setError(undefined);
  }, [active, project]);

  useEffect(() => () => {
    generation.current++;
    if (pending.current !== "approve") release(current.current);
    current.current = null;
  }, [active, project]);

  async function prepare() {
    if (!active || !connected || pending.current || current.current) return;
    const epoch = generation.current;
    pending.current = "prepare";
    setBusy("prepare");
    setError(undefined);
    try {
      const response = await latest.current.prepare({ project });
      if (epoch !== generation.current || !visible.current) {
        if (response.ok) release(response.value);
        return;
      }
      if (!response.ok) { setError(response.message); return; }
      current.current = response.value;
      setPreview(response.value);
    } catch {
      if (epoch === generation.current) setError("Could not prepare an episode review.");
    } finally {
      pending.current = null;
      if (mounted.current) setBusy(null);
    }
  }

  function dismiss() {
    if (pending.current === "approve") return;
    release(current.current);
    current.current = null;
    setPreview(null);
    setError(undefined);
  }

  async function approve() {
    const batch = current.current;
    if (!active || !connected || pending.current || !batch?.id || !batch.model || !batch.episodes.length) return;
    const epoch = generation.current;
    pending.current = "approve";
    setBusy("approve");
    setError(undefined);
    try {
      const response = await latest.current.approve({ id: batch.id });
      if (!response.ok) {
        if (epoch !== generation.current || !visible.current) release(batch);
        else setError(response.message);
        return;
      }
      if (mounted.current) reconcile(response.value);
    } catch {
      // A transport failure may happen after the host accepts approval. Read status; never resend approval.
      if (mounted.current) reconcile(null);
    } finally {
      pending.current = null;
      if (mounted.current) setBusy(null);
    }
  }

  function reconcile(job: ReviewJob | null) {
    current.current = null;
    setPreview(null);
    setApproval({ project, job });
    setRevision(value => value + 1);
  }

  return { preview: active ? preview : null, busy, error, approval, revision, prepare, approve, dismiss };
}
