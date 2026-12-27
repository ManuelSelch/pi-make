import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { PluginUIHost, PluginUIProviderProps } from "@manuelselch/pi-sdk/plugins";

const FolderOpeningContext = createContext<{
  host: PluginUIHost;
  opened: boolean;
  cloning: boolean;
  failure?: string;
  open(): void;
  openClone(): void;
  close(): void;
} | undefined>(undefined);

export function FolderOpeningProvider({ host, children }: PluginUIProviderProps<ReactNode>) {
  const [opened, setOpened] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [failure, setFailure] = useState<string>();
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => { pending.current?.abort(); pending.current = null; }, []);

  function open() {
    if (opened || cloning || failure || pending.current) return;
    if (!host.connected || !host.openLocalFolderSession) { setOpened(true); return; }
    const operation = new AbortController();
    pending.current = operation;
    void host.openLocalFolderSession(host.projectPath, operation.signal).then(result => {
      if (!operation.signal.aborted && result === "unavailable") setOpened(true);
    }, error => {
      if (!operation.signal.aborted) setFailure(error instanceof Error ? error.message : "Unable to open the folder.");
    }).finally(() => { if (pending.current === operation) pending.current = null; });
  }
  function openClone() {
    if (!host.connected || opened || cloning || failure || pending.current) return;
    setCloning(true);
  }
  function close() { setOpened(false); setCloning(false); setFailure(undefined); }

  return <FolderOpeningContext.Provider value={{ host, opened, cloning, failure, open, openClone, close }}>
    {children}
  </FolderOpeningContext.Provider>;
}

export function useFolderOpening() {
  const value = useContext(FolderOpeningContext);
  if (!value) throw new Error("Folder opening must be used inside FolderOpeningProvider");
  return value;
}

export function useOpenFolderAction() {
  return { run: useFolderOpening().open };
}

export function useCloneRepositoryAction() {
  const { host, openClone } = useFolderOpening();
  return { run: openClone, disabled: !host.connected, keywords: ["git", "repo"] };
}

export function useFolderPickerOpen() {
  const { opened, cloning, failure } = useFolderOpening();
  return opened || cloning || failure !== undefined;
}
