import { useEffect, useRef, useState } from "react";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { parseRepositoryUrl, repositoryCloneContract } from "../../repository-clone.js";

type Location = ReturnType<typeof repositoryCloneContract.methods.root.output.parse>;
type Progress = "cloning" | "opening";
const delay = () => new Promise(resolve => setTimeout(resolve, 600));
const newJobId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");

export function useRepositoryClone(host: PluginUIHost, opened: boolean, close: () => void) {
  const [url, setUrl] = useState("");
  const [location, setLocation] = useState<Location>();
  const [locationError, setLocationError] = useState(false);
  const [locationAttempt, setLocationAttempt] = useState(0);
  const [error, setError] = useState<string>();
  const [progress, setProgress] = useState<Progress>();
  const [checkout, setCheckout] = useState<string>();
  const jobId = useRef<string>(undefined);
  const operation = useRef<AbortController | null>(null);
  const request = host.request;
  const repository = parseRepositoryUrl(url);

  useEffect(() => {
    if (!opened || !host.connected) return;
    const controller = new AbortController();
    setLocationError(false);
    void request(client => client.plugin(repositoryCloneContract).root({}, { signal: controller.signal })).then(
      result => { if (!controller.signal.aborted) setLocation(result); },
      () => { if (!controller.signal.aborted) setLocationError(true); },
    );
    return () => controller.abort();
  }, [opened, host.connected, request, locationAttempt]);

  useEffect(() => () => { operation.current?.abort(); }, []);

  function dismiss() {
    if (operation.current) return;
    close();
    setUrl("");
    setError(undefined);
    setCheckout(undefined);
    setLocation(undefined);
    setLocationError(false);
    jobId.current = undefined;
  }

  function updateUrl(value: string) {
    setUrl(value);
    setError(undefined);
    jobId.current = undefined;
  }

  async function submit() {
    if (!host.connected || operation.current) return;
    if (!checkout && (!repository || !location)) return;
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    let path = checkout;
    setError(undefined);
    try {
      if (!path && repository) {
        setProgress("cloning");
        const id = jobId.current ??= newJobId();
        let result = await request(client => client.plugin(repositoryCloneContract).start({ id, url: repository.url }, { signal }));
        while (result.status === "cloning" && !signal.aborted) {
          await delay();
          if (signal.aborted) return;
          result = await request(client => client.plugin(repositoryCloneContract).status({ id }, { signal }));
        }
        if (signal.aborted || result.status === "cloning") return;
        if (result.status === "failed") {
          jobId.current = undefined;
          setError(result.message);
          return;
        }
        path = result.path;
        setCheckout(path);
      }
      if (!path || signal.aborted) return;
      setProgress("opening");
      await host.createSession(path, signal);
      if (!signal.aborted) {
        operation.current = null;
        dismiss();
      }
    } catch {
      if (!signal.aborted) setError(path
        ? "The checkout is saved. Retry to open it without cloning again."
        : "Couldn’t confirm the clone status. Retry to check the same request.");
    } finally {
      if (operation.current === controller) operation.current = null;
      if (!signal.aborted) setProgress(undefined);
    }
  }

  const destination = checkout ?? (location && repository
    ? location.path + (location.path.endsWith(location.separator) ? "" : location.separator) + repository.name
    : location?.path);

  return { url, destination, checkout, progress, error, locationError,
    invalidUrl: !!url.trim() && !repository, canSubmit: host.connected && (!!checkout || (!!location && !!repository)),
    updateUrl, dismiss, submit, reloadLocation: () => setLocationAttempt(attempt => attempt + 1) };
}
