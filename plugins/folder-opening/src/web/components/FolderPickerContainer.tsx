import { useMemo } from "react";
import { Alert, Modal } from "@mantine/core";
import { useFolderOpening } from "../stores/FolderOpeningProvider.js";
import { createFolderClient } from "../lib/folder-client.js";
import { FolderPicker } from "./FolderPicker.js";
import { CloneRepositoryDialog } from "./CloneRepositoryDialog.js";

/** Plugin-owned integration: shell capabilities in, picker behavior stays here. */
export function FolderPickerContainer() {
  const { host, opened, cloning, failure, close } = useFolderOpening();
  const { browseDirectories } = useMemo(() => createFolderClient(host.request), [host.request]);
  const focusReturn = host.useOverlayFocus(opened);
  const errorFocus = host.useOverlayFocus(failure !== undefined);
  const cloneFocus = host.useOverlayFocus(cloning);
  return <>
    <FolderPicker {...focusReturn} opened={opened} connected={host.connected} initialPath={host.projectPath}
      onClose={close} browseDirectories={browseDirectories} startSession={host.createSession} />
    <Modal {...errorFocus} opened={failure !== undefined} onClose={close} title="Couldn’t open folder" closeButtonProps={{ "aria-label": "Close" }} centered>
      <Alert color="red" variant="light" role="alert">{failure}</Alert>
    </Modal>
    <CloneRepositoryDialog {...cloneFocus} key={host.serverEndpoint} opened={cloning} host={host} close={close} />
  </>;
}
