import { execFile } from "node:child_process";
import { mkdir, realpath, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { parseRepositoryUrl, type CloneRequest, type CloneResult } from "../repository-clone.js";

const runGit = promisify(execFile);
const expiryMs = 10 * 60_000;
const maxJobs = 64;
type Failure = Extract<CloneResult, { status: "failed" }>;
type Job = { url: string; result: CloneResult; expires: number };
const failed = (code: Failure["code"], message: string): Failure => ({ status: "failed", code, message });

async function cloneWithGit(url: string, destination: string): Promise<void> {
  const hooks = process.platform === "win32" ? "NUL" : "/dev/null";
  await runGit("git", ["-c", `core.hooksPath=${hooks}`, "clone", "--template=", "--", url, destination], {
    timeout: 5 * 60_000, killSignal: "SIGKILL", maxBuffer: 1024 * 1024,
    env: { ...process.env, GIT_ALLOW_PROTOCOL: "https:ssh", GIT_TERMINAL_PROMPT: "0",
      GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o StrictHostKeyChecking=yes", GIT_LFS_SKIP_SMUDGE: "1" },
  });
}

export class RepositoryCloneService {
  private readonly jobs = new Map<string, Job>();
  private running = false;
  private readonly root: string;

  constructor(root = process.env.PI_CHAT_REPOSITORY_ROOT || join(homedir(), "repos"),
    private readonly clone: (url: string, destination: string) => Promise<void> = cloneWithGit) {
    this.root = resolve(root);
  }

  location() {
    return { path: this.root, separator: sep as "/" | "\\" };
  }

  start({ id, url }: CloneRequest): CloneResult {
    const repository = parseRepositoryUrl(url);
    if (!repository) return failed("invalidUrl", "Enter an HTTPS or SSH Git URL without embedded credentials.");
    this.prune();
    const previous = this.jobs.get(id);
    if (previous) return previous.url === repository.url ? previous.result : failed("invalidJob", "This clone request ID is already in use.");
    if (this.running || this.jobs.size >= maxJobs)
      return failed("busy", "The server is busy cloning repositories. Try again shortly.");

    const job: Job = { url: repository.url, result: { status: "cloning" }, expires: Infinity };
    this.jobs.set(id, job);
    this.running = true;
    void this.checkout(repository.url, repository.name).then(result => {
      job.result = result;
      job.expires = Date.now() + expiryMs;
      this.running = false;
    });
    return job.result;
  }

  status(id: string): CloneResult {
    this.prune();
    return this.jobs.get(id)?.result ?? failed("invalidJob", "Clone status is no longer available. Check the destination with Open folder before retrying.");
  }

  private prune() {
    const now = Date.now();
    for (const [id, job] of this.jobs) if (job.expires <= now) this.jobs.delete(id);
  }

  private async checkout(url: string, name: string): Promise<CloneResult> {
    let ownedPath: string | undefined;
    try {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      const path = join(await realpath(this.root), name);
      try { await mkdir(path, { mode: 0o700 }); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST")
          return failed("destinationExists", "The destination already exists. Use Open folder to open it if it is the intended checkout.");
        throw error;
      }
      ownedPath = path;
      await this.clone(url, path);
      return { status: "ready", path };
    } catch {
      const cleaned = !ownedPath || await rm(ownedPath, { recursive: true, force: true }).then(() => true, () => false);
      return failed("cloneFailed", cleaned
        ? "Check the Git URL and Git access on the selected server, then try again."
        : "The clone failed and the server couldn’t remove the partial checkout. Inspect the destination before retrying.");
    }
  }
}
