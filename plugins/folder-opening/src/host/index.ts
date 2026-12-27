import { definePlugin, type HostPluginEntry } from "@manuelselch/pi-sdk/plugins";
import { folderOpeningContract, type FolderBrowseResult } from "../contract.js";
import { DirectoryBrowserService, DirectoryOperationError } from "./directory-browser-service.js";
import { repositoryCloneContract } from "../repository-clone.js";
import { RepositoryCloneService } from "./repository-clone-service.js";

/** Owns browsing and cloning independently of Pi sessions. */
export function createFolderOpeningHost(directories: Pick<DirectoryBrowserService, "browse"> = new DirectoryBrowserService(),
  repositories: Pick<RepositoryCloneService, "location" | "start" | "status"> = new RepositoryCloneService()): HostPluginEntry {
  return { setup(ctx) {
    ctx.provide(folderOpeningContract, { browse: async (request): Promise<FolderBrowseResult> => {
      try {
        const { parentPath, nextCursor, ...listing } = await directories.browse(request);
        return { ok: true, listing: { ...listing,
          ...(parentPath === undefined ? {} : { parentPath }),
          ...(nextCursor === undefined ? {} : { nextCursor }),
        } } satisfies FolderBrowseResult;
      } catch (error) {
        if (error instanceof DirectoryOperationError) return { ok: false, error: { code: error.code, message: error.message } };
        return { ok: false, error: { code: "operationFailed", message: "Unable to read this server folder." } };
      }
    } });
    ctx.provide(repositoryCloneContract, {
      root: () => repositories.location(),
      start: request => repositories.start(request),
      status: ({ id }) => repositories.status(id),
    });
  } };
}

export * from "../contract.js";
export { repositoryCloneContract } from "../repository-clone.js";
export { DirectoryBrowserService, DirectoryOperationError } from "./directory-browser-service.js";

/** Host definition; importing it does not activate the provider. */
export const folderOpeningPlugin = definePlugin({
  id: "folder-opening",
  provides: [folderOpeningContract, repositoryCloneContract],
  host: () => createFolderOpeningHost(),
});
