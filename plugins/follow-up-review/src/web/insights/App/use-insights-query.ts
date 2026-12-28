import { useEffect, useRef, useState } from "react";
import type { Query, Result } from "./rpc.js";

export function useInsightsQuery<T>(key: string, enabled: boolean, read: () => Promise<Result<T>>): Query<T> {
  const latest = useRef(read);
  latest.current = read;
  const [result, setResult] = useState<{ key: string; query: Query<T> }>();
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setResult(previous => ({ key, query: { data: previous?.key === key ? previous.query.data : undefined, pending: true } }));
    void (async () => {
      try {
        const response = await latest.current();
        if (!live) return;
        if (response.ok) setResult({ key, query: { data: response.value } });
        else setResult(previous => ({ key, query: { data: previous?.query.data, error: response.message } }));
      } catch {
        if (live) setResult(previous => ({ key, query: { data: previous?.query.data, error: "Could not load data from the host." } }));
      }
    })();
    return () => { live = false; };
  }, [enabled, key]);
  return result?.key === key ? result.query : { pending: enabled };
}
