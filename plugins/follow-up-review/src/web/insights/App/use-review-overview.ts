import { useEffect, useRef, useState } from "react";
import type { InsightsHandlers, ReviewOverview } from "../../../insights-contract.js";
import type { Query } from "./rpc.js";

export function useReviewOverview(rpc: InsightsHandlers, project: string | null, connected: boolean, revision: number, monitor: boolean) {
  const latest = useRef(rpc);
  latest.current = rpc;
  const inFlight = useRef<Promise<unknown> | null>(null);
  const [result, setResult] = useState<{ project: string | null; revision: number; query: Query<ReviewOverview> }>();

  useEffect(() => {
    if (!connected) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let running = monitor;

    async function poll() {
      while (inFlight.current) await inFlight.current;
      if (!live) return;
      const read = Promise.resolve().then(() => latest.current.review({ project }));
      const settled = read.then(() => undefined, () => undefined);
      inFlight.current = settled;
      try {
        const response = await read;
        if (!live) return;
        if (response.ok) {
          running = response.value.job?.status === "running";
          setResult({ project, revision, query: { data: response.value } });
        } else {
          showError(response.message);
        }
      } catch {
        if (live) showError("Could not load saved episode reviews from the host.");
      } finally {
        inFlight.current = null;
        if (live && running) timer = setTimeout(() => { void poll(); }, 1200);
      }
    }

    function showError(error: string) {
      setResult(previous => ({ project, revision: previous?.revision ?? -1,
        query: { error, data: previous?.project === project ? previous.query.data : undefined } }));
    }

    void poll();
    return () => { live = false; clearTimeout(timer); };
  }, [connected, monitor, project, revision]);

  return {
    query: result?.project === project ? result.query : { pending: connected },
    reconciled: result?.project === project && result.revision === revision && !result.query.error,
  };
}
