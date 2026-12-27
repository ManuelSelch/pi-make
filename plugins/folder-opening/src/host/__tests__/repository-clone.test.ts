import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { RepositoryCloneService } from "../repository-clone-service.js";

const url = "https://github.com/acme/field-notes.git";
const id = "a".repeat(32);
const other = "b".repeat(32);
let temporary: string;
let root: string;

beforeEach(async () => { temporary = await mkdtemp(join(tmpdir(), "pi-clone-")); root = join(temporary, "repos"); });
afterEach(async () => { await rm(temporary, { recursive: true, force: true }); });

test("returns promptly, clones once on the selected host, and retains the checkout for opening", async () => {
  const clone = vi.fn(async (_url: string, destination: string) => { await writeFile(join(destination, "README.md"), "from Git"); });
  const service = new RepositoryCloneService(root, clone);
  expect(service.start({ id, url })).toEqual({ status: "cloning" });
  const path = join(await realpath(temporary), "repos", "field-notes");
  await vi.waitFor(() => expect(service.status(id)).toEqual({ status: "ready", path }));
  expect(service.start({ id, url })).toEqual({ status: "ready", path });
  expect(clone).toHaveBeenCalledExactlyOnceWith(url, path);
  expect(await readFile(join(path, "README.md"), "utf8")).toBe("from Git");
});

test("won’t overwrite an existing checkout or follow a destination link", async () => {
  const clone = vi.fn();
  const service = new RepositoryCloneService(root, clone);
  await mkdir(root);
  const outside = await mkdtemp(join(temporary, "outside-"));
  await symlink(outside, join(root, "field-notes"), "junction");
  service.start({ id, url });
  await vi.waitFor(() => expect(service.status(id)).toMatchObject({ status: "failed", code: "destinationExists" }));
  expect(await readdir(outside)).toEqual([]);
  expect(clone).not.toHaveBeenCalled();
});

test("removes a partial checkout after failure without returning raw Git errors", async () => {
  const service = new RepositoryCloneService(root, async (_url, destination) => {
    await writeFile(join(destination, "partial"), "partial");
    throw new Error("secret credentials in subprocess output");
  });
  service.start({ id, url });
  await vi.waitFor(() => expect(service.status(id)).toMatchObject({ status: "failed", code: "cloneFailed" }));
  expect(JSON.stringify(service.status(id))).not.toContain("secret credentials");
  expect(await readdir(root)).toEqual([]);
});

test("rejects unsafe URLs and conflicting jobs without invoking Git again", async () => {
  const clone = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const service = new RepositoryCloneService(root, clone);
  expect(service.start({ id, url: "file:///private/notes.git" })).toMatchObject({ status: "failed", code: "invalidUrl" });
  expect(service.start({ id, url })).toEqual({ status: "cloning" });
  expect(service.start({ id, url: "git@github.com:acme/another.git" })).toMatchObject({ status: "failed", code: "invalidJob" });
  expect(service.start({ id: other, url })).toMatchObject({ status: "failed", code: "busy" });
  await vi.waitFor(() => expect(service.status(id)).toMatchObject({ status: "ready" }));
  expect(clone).toHaveBeenCalledTimes(1);
});
