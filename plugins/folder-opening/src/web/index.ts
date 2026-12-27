import { definePlugin, type PluginUI } from "@manuelselch/pi-sdk/plugins";
import type { ReactNode } from "react";
import { folderOpeningContract } from "../contract.js";
import { repositoryCloneContract } from "../repository-clone.js";
import { FolderOpeningProvider, useCloneRepositoryAction, useOpenFolderAction, useFolderPickerOpen } from "./stores/FolderOpeningProvider.js";
import { FolderPickerContainer } from "./components/FolderPickerContainer.js";

export const folderOpeningUI: PluginUI<ReactNode> = {
  Provider: FolderOpeningProvider,
  commands: [{
    id: "folder-opening.open",
    name: "Open folder…",
    description: "Choose a folder to start a session",
    placements: ["menus", "projects"],
    useAction: useOpenFolderAction,
  }, {
    id: "folder-opening.clone",
    name: "Clone repository…",
    description: "Clone a Git repository on this server and open a session",
    placements: ["menus", "projects"],
    useAction: useCloneRepositoryAction,
  }],
  Overlay: FolderPickerContainer,
  useOverlayOpen: useFolderPickerOpen,
};

export * from "../contract.js";
export { repositoryCloneContract } from "../repository-clone.js";
export { FolderPicker } from "./components/FolderPicker.js";
export { createFolderClient } from "./lib/folder-client.js";

/** Web definition; importing it does not mount the UI. */
export const folderOpeningPlugin = definePlugin({
  id: "folder-opening",
  provides: [folderOpeningContract, repositoryCloneContract],
  web: () => folderOpeningUI,
});
