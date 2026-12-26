import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import type { LoadExtensionsResult } from "@earendil-works/pi-coding-agent";

function belongsToDeprecatedWorktreePackage(extensionPath: string): boolean {
  if (!isAbsolute(extensionPath)) return false;
  // The SDK populates package source metadata after extensionsOverride runs.
  for (let dir = dirname(extensionPath); ; dir = dirname(dir)) {
    try {
      const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name?: string };
      return manifest.name === "@pify/worktree";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dir === dirname(dir)) return false;
    }
  }
}

/** Withdraw the old package from managed sessions without editing the user's Pi settings. */
export function disableDeprecatedWorktreeExtension(result: LoadExtensionsResult): LoadExtensionsResult {
  return {
    ...result,
    extensions: result.extensions.filter(extension =>
      !extension.commands.has("worktree") || !belongsToDeprecatedWorktreePackage(extension.resolvedPath)),
  };
}
