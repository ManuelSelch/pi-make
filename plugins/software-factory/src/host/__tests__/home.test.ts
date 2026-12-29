import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { HostPluginContext, RemoteContractImplementation } from "@manuelselch/pi-sdk/plugins";
import { expect, test, vi } from "vitest";
import { factoryContract } from "../../contract.js";
import { discoverTarget, homePaths, repositoryId, selectCiWorkflow, type HomeSetup } from "../config.js";
import { createFactoryPlugin, type FactoryServices } from "../index.js";
import { openStore } from "../state.js";

vi.mock("../config.js", async importOriginal => ({
  ...await importOriginal<typeof import("../config.js")>(),
  discoverTarget: vi.fn((repository: string) => Promise.resolve({ repository, githubRepository: `example/${basename(repository)}`, branch: "main", ciWorkflow: "ci.yml" })),
}));

vi.mock("../commands.js", () => ({
  createCommands: ({ repository }: { repository: string }) => ({
    inRepository: (path: string) => Promise.resolve(path === repository),
    candidateCurrent: () => Promise.resolve(true),
  }),
}));

test("registers local orchestration tools without configuring an automatic Factory repository", async () => {
  const directory = await mkdtemp(join(tmpdir(), "factory-local-host-"));
  const signal = new AbortController().signal;
  const cleanup: Array<() => void> = [];
  const root = join(directory, "repo");
  const checkout = { projectPath: join(directory, "task"), branch: "app-1-add-task" };
  const services = {
    getSession: vi.fn(async () => ({ projectPath: root, status: "idle" as const })), getSessions: vi.fn(async () => []),
    createSession: vi.fn(async () => "worker"), runSessionTurn: vi.fn(async () => {}),
    archiveSession: vi.fn(), openSavedSession: vi.fn(), onSessionInput: () => () => {}, recordSessionNotice: vi.fn(),
  } satisfies FactoryServices;
  const factory = createFactoryPlugin(services, directory);
  const registerTool = vi.fn();
  const task = { id: "task-1", ticketId: "APP-1", title: "Add task", description: "Task scope." };
  let link: typeof checkout | null = null;
  const addCheckout = vi.fn(async () => ({ ok: true, value: { projectPath: checkout.projectPath } }));
  const contracts = {
    kaneo: {
      tasks: async () => ({ ok: true, value: { mapping: { projectId: "project" }, tasks: [task] } }),
      detail: async () => ({ ok: true, value: task }),
      "worktree-link": async () => ({ ok: true, value: link }),
      "save-worktree-link": async (input: { checkout: typeof checkout }) => ({ ok: true, value: link = input.checkout }),
    },
    worktrees: {
      "launch-context": async () => ({ ok: true, value: { repositoryPath: root, defaultBase: "refs/heads/main", local: ["refs/heads/main"] } }),
      "add-checkout": addCheckout,
    },
  };
  try {
    await (await factory.plugin.host!()).setup({
      signal, provide: vi.fn(), consume: ({ id }: { id: keyof typeof contracts }) => contracts[id],
      onCleanup: (callback: () => void) => cleanup.push(callback),
    } as unknown as HostPluginContext);
    factory.sessionTools({ registerTool, on: vi.fn() }, { signal, viewSessionId: id => id, startSession: vi.fn(), relocateWhenIdle: vi.fn() });
    const call = (name: string, value: object, id = "planner") => registerTool.mock.calls.find(([tool]) => tool.name === name)![0]
      .execute("call", value, signal, undefined, { sessionManager: { getSessionId: () => id } });
    await expect(call("factory_verify", { task: "APP-1" })).rejects.toThrow("No linked task worktree");
    expect(await call("factory_start", { task: "APP-1" })).toMatchObject({ details: { started: true, checkout, sessionId: "worker" } });
    expect(addCheckout).toHaveBeenCalledExactlyOnceWith({ projectPath: root, branch: checkout.branch, base: "refs/heads/main" });
    expect(services.runSessionTurn).toHaveBeenCalledExactlyOnceWith("worker", expect.stringContaining("Work on APP-1: Add task\n\nTask scope."), expect.any(AbortSignal));
    await call("factory_report", { kind: "blocker", detail: "Needs a decision." }, "worker");
    expect(await call("factory_status", { task: "task-1" })).toMatchObject({ details: { checkout, lastReport: { report: { kind: "blocker", detail: "Needs a decision." } } } });
    expect(await call("factory_start", { task: "task-1" })).toMatchObject({ details: { started: false, checkout } });
    expect(services.createSession).toHaveBeenCalledTimes(1);
  } finally {
    cleanup.reverse().forEach(callback => callback());
    await rm(directory, { recursive: true, force: true });
  }
});

test("Home isolates same-ID runs and retains other repositories when a binding is unavailable", async () => {
  const directory = await mkdtemp(join(tmpdir(), "factory-home-"));
  let cleanup: (() => void) | undefined;
  try {
    const pipeline = join(directory, "extensions", "pipeline", "core");
    await mkdir(pipeline, { recursive: true });
    await writeFile(join(pipeline, "pipeline.ts"), "");
    const paths = homePaths(directory);
    const id = "same-task-id";
    async function seed(name: string, marker: string, done = false) {
      const repository = join(directory, name);
      const setup: HomeSetup = {
        target: { repository, githubRepository: `example/${name}`, branch: "main", ciWorkflow: "ci.yml" },
        scope: { repository: join(repository, ".git"), instance: "kaneo", workspaceId: "workspace", projectId: name },
        account: "worker", reviewerId: "reviewer", statuses: { todo: "todo", progress: "progress", review: "review", done: "done" },
      };
      const { config, binding } = await paths.runtime(setup);
      const store = await openStore(config.stateFile, binding);
      const revision = randomUUID();
      const sha = marker.repeat(40);
      store.runs.push({ id, title: name, ticket: `${name}-1`, since: 0, attempts: 0, step: done ? "done" : "approval", archivePending: done ? true : undefined, issue: done ? undefined : "approval", reviewId: revision,
        sessionId: `session-${name}`, sessionPath: join(directory, `${name}.jsonl`), worktree: join(directory, `work-${name}`), reviewerOwns: true, candidate: { sha, base: "a".repeat(40) },
        branchCheck: { branch: `software-factory/${name}`, sha, started: 0, status: "green" } });
      await store.save();
      return { setup, revision, repositoryId: repositoryId(repository) };
    }
    const alpha = await seed("alpha", "b");
    const beta = await seed("beta", "c");
    const gamma = await seed("gamma", "d");
    const delta = await seed("delta", "e", true);
    const repos = [alpha, beta, gamma];
    await paths.save(repos.map(entry => entry.setup));
    const getSession = vi.fn((id: string) => Promise.resolve({ projectPath: alpha.setup.target.repository, status: "idle" as const,
      sessionPath: id === "reopened-alpha" ? join(directory, "alpha.jsonl") : undefined }));
    const archiveSession = vi.fn<FactoryServices["archiveSession"]>().mockResolvedValue(undefined);
    const service = createFactoryPlugin({
      getSession, getSessions: vi.fn(), archiveSession,
      createSession: vi.fn(), openSavedSession: vi.fn(), runSessionTurn: vi.fn(),
      onSessionInput: () => () => {}, recordSessionNotice: vi.fn(),
    }, directory);
    const host = await service.plugin.host!();
    let rpc!: RemoteContractImplementation<typeof factoryContract>;
    const queue = vi.fn(async () => []);
    const verify = vi.fn(({ projectPath }: { projectPath: string }) => {
      const entry = [alpha, beta, delta].find(repo => repo.setup.target.repository === projectPath);
      return Promise.resolve(entry ? { ...entry.setup, project: basename(projectPath), accounts: [{ id: "worker", name: "Pi" }] } : null);
    });
    vi.useFakeTimers();
    await host.setup({
      signal: new AbortController().signal,
      provide: (_contract: unknown, methods: typeof rpc) => { rpc = methods; },
      consume: () => ({
        repositories: () => Promise.resolve([...repos, delta].map(repo => ({ projectPath: repo.setup.target.repository }))),
        setup: verify, queue, lookup: () => Promise.resolve({ status: "review", assigneeId: "reviewer" }),
      }),
      onCleanup: (callback: () => void) => { cleanup = callback; },
    } as unknown as HostPluginContext);
    await vi.advanceTimersByTimeAsync(60_000);
    await rpc["home-board"]({});
    expect(queue).not.toHaveBeenCalled();
    expect(verify).not.toHaveBeenCalled();

    expect(await Promise.all([
      rpc["reload-queue"]({ repositoryId: alpha.repositoryId }),
      rpc["reload-queue"]({ repositoryId: alpha.repositoryId }),
    ])).toEqual([true, true]);
    expect(queue).toHaveBeenCalledExactlyOnceWith({ scope: alpha.setup.scope, status: "todo", assignee: "worker" });
    expect(await rpc["reload-queue"]({ repositoryId: gamma.repositoryId })).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(queue).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledTimes(2);

    const home = await rpc["home-board"]({});
    expect(home.repositories.map(repo => [repo.repository, repo.board.status])).toEqual([["example/alpha", "ready"], ["example/beta", "ready"], ["example/gamma", "unavailable"]]);
    expect((await rpc.board({ sessionId: "session" })).active[0]?.title).toBe("alpha");
    expect(await rpc["session-run"]({ sessionId: "session" })).toBeNull();
    expect(await rpc["session-run"]({ sessionId: "session-beta" })).toBeNull();
    expect(await rpc["session-run"]({ sessionId: "session-alpha" })).toMatchObject({ status: "ready", run: { title: "alpha" } });
    expect(await rpc["session-run"]({ sessionId: "reopened-alpha" })).toMatchObject({ status: "ready", run: { title: "alpha" } });
    expect(home.repositories[0]?.board.active[0]).toMatchObject({ featureBranch: "software-factory/alpha", approvalRevision: alpha.revision });
    expect(home.repositories[1]?.board.active[0]).toMatchObject({ featureBranch: "software-factory/beta", approvalRevision: beta.revision });
    expect(await rpc.approve({ id, repositoryId: gamma.repositoryId, revision: gamma.revision })).toBe(false);
    expect(await rpc.approve({ id, repositoryId: alpha.repositoryId, revision: beta.revision })).toBe(false);
    expect(await rpc["pause-run"]({ id, repositoryId: alpha.repositoryId, paused: true })).toBe(true);
    expect(await rpc.approve({ id, repositoryId: alpha.repositoryId, revision: alpha.revision })).toBe(true);
    const afterApproval = (await rpc["home-board"]({})).repositories;
    expect(afterApproval[0]?.board.active[0]).toMatchObject({ approved: true, paused: true });
    expect(afterApproval[1]?.board.active[0]).toMatchObject({ issue: "approval", approvalRevision: beta.revision });
    getSession.mockClear();

    const add = { repositoryId: delta.repositoryId, account: "worker" };
    expect((await rpc["repository-settings"]({})).mapped).toEqual([{ repositoryId: delta.repositoryId, label: "delta" }]);
    expect(await rpc.settings({ repositoryId: delta.repositoryId })).toMatchObject({ kind: "ready", repository: "example/delta", accounts: [{ id: "worker", name: "Pi" }] });
    expect(await rpc.configure({ ...add, repositoryId: "not-a-mapping" })).toMatchObject({ kind: "needs-mapping" });
    vi.mocked(discoverTarget).mockImplementationOnce(async () => { selectCiWorkflow([], "main"); throw new Error("Expected missing workflow"); });
    expect(await rpc.settings({ repositoryId: delta.repositoryId })).toEqual({ kind: "missing-workflow", branch: "main", accounts: [] });
    verify.mockRejectedValueOnce(new Error("private Kaneo request details"));
    expect(await rpc.settings({ repositoryId: delta.repositoryId })).toEqual({ kind: "kaneo-unavailable", accounts: [] });
    expect(await rpc.configure({ ...add, account: "removed" })).toEqual({ kind: "account-unavailable", accounts: [] });
    await rm(pipeline, { recursive: true });
    expect(await rpc.configure(add)).toEqual({ kind: "pipeline-unavailable", accounts: [] });
    await mkdir(pipeline, { recursive: true });
    await writeFile(join(pipeline, "pipeline.ts"), "");
    expect(await rpc.configure(add)).toMatchObject({ kind: "ready", account: "worker" });
    expect((await rpc["repository-settings"]({})).configured).toContainEqual(expect.objectContaining({ repository: "example/delta", account: "Pi", state: "idle" }));
    expect(await rpc["remove-repository"]({ repositoryId: beta.repositoryId })).toBe("in-use");
    expect(await rpc["remove-repository"]({ repositoryId: delta.repositoryId })).toBe("removed");
    expect((await paths.read()).map(setup => setup.target.githubRepository)).toEqual(["example/alpha", "example/beta", "example/gamma"]);
    expect((await rpc["repository-settings"]({})).mapped).toEqual([{ repositoryId: delta.repositoryId, label: "delta" }]);
    expect(await rpc.configure(add)).toMatchObject({ kind: "ready" });
    const restored = (await rpc["home-board"]({})).repositories.find(repo => repo.repositoryId === delta.repositoryId);
    expect(restored?.board.recent[0]?.title).toBe("delta");
    expect(getSession).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(30_000);

    expect(archiveSession).toHaveBeenCalledExactlyOnceWith(join(directory, "delta.jsonl"), true);
  } finally {
    cleanup?.();
    vi.useRealTimers();
    await rm(directory, { recursive: true, force: true });
  }
});
