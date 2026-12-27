import { folderOpeningPlugin, folderOpeningContract, repositoryCloneContract } from "../host/index.js";

export function createPlugin() {
  return { plugin: folderOpeningPlugin, rpcContracts: [folderOpeningContract, repositoryCloneContract] };
}
