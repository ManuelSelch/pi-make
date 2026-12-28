import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { createFactoryConnection } from "../factory-connection.js";

test("reuses the Home mapping and returns member IDs, not credentials", async () => {
  const root = await mkdtemp(join(tmpdir(), "factory-kaneo-"));
  const repository = join(root, "Zebra");
  const other = join(root, "alpha");
  try {
    for (const checkout of [repository, other]) execFileSync("git", ["init", "-q", checkout]);
    const gitDir = await realpath(join(repository, ".git"));
    const otherGitDir = await realpath(join(other, ".git"));
    const storageFile = join(root, "mapping.json");
    await writeFile(storageFile, JSON.stringify({
      [JSON.stringify(["https://example.test/api", gitDir])]: { workspaceId: "w", projectId: "p" },
      [JSON.stringify(["https://example.test/api", otherGitDir])]: { workspaceId: "w", projectId: "p" },
      [JSON.stringify(["https://other.test/api", gitDir])]: { workspaceId: "w", projectId: "other" },
      [JSON.stringify(["https://example.test/api", join(repository, "missing.git")])]: { workspaceId: "w", projectId: "missing" },
    }));
    const responses: Record<string, unknown> = {
      "/api/project/p": { id: "p", name: "Test", workspaceId: "w", slug: "test" },
      "/api/user/me": { id: "review", name: "Reviewer" },
      "/api/workspace/w/members": [{ id: "review", name: "Reviewer" }, { id: "tsf", name: "Factory" }],
      "/api/task/tasks/p": { data: { columns: [["to-do", "Todo"], ["in-progress", "In progress"], ["in-review", "In review"], ["done", "Done"]]
        .map(([slug, name]) => ({ id: slug, slug, name, isFinal: slug === "done", tasks: [] })), plannedTasks: [], archivedTasks: [] },
        pagination: { totalPages: 1, page: 1, relatedPage: 1, relatedTotalPages: 1 } },
    };
    const fetch = vi.fn<typeof globalThis.fetch>(async url => {
      const pathname = new URL(String(url)).pathname;
      return Response.json(responses[pathname] ?? {});
    });
    const connection = createFactoryConnection({ apiUrl: "https://example.test", apiKey: "test-only", storageFile, fetch });
    expect(await connection.repositories({})).toEqual([{ projectPath: await realpath(other) }, { projectPath: await realpath(repository) }]);
    expect(fetch).not.toHaveBeenCalled();
    const setup = await connection.setup({ projectPath: repository });
    expect(setup?.accounts).toEqual([{ id: "tsf", name: "Factory" }]);
    expect(setup?.reviewerId).toBe("review");
    expect(JSON.stringify(setup)).not.toContain("test-only");
    await writeFile(storageFile, "{}");
    const count = fetch.mock.calls.length;
    await expect(connection.queue({ scope: setup!.scope, status: "to-do", assignee: "tsf" })).rejects.toThrow("mapping changed");
    expect(fetch).toHaveBeenCalledTimes(count);
  } finally { await rm(root, { recursive: true, force: true }); }
});
