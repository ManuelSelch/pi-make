import { ChildProcess, execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAgentSessionFromServices, type AgentSession } from "@earendil-works/pi-coding-agent";
import { operationSchemas, type Result } from "@manuelselch/pi-sdk/protocol";
import { createPlugin } from "@manuelselch/pi-plugin-worktrees/catalog/host";
import { expect, vi } from "vitest";
import { createPiServer, type PiServer } from "../../src/index.js";
import { v2Socket } from "./v2-socket.js";

vi.mock("@earendil-works/pi-coding-agent", async importOriginal => ({
  ...await importOriginal<typeof import("@earendil-works/pi-coding-agent")>(),
  createAgentSessionFromServices: vi.fn(),
}));

vi.mock("node:child_process", async importOriginal => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return { ...actual, execFile: vi.fn(actual.execFile) };
});

export class WorktreeSessionDriver {
  private root!: string;
  private source!: string;
  private target!: string;
  private server?: PiServer;
  private wire!: Awaited<ReturnType<typeof v2Socket>>;
  private origin!: Result<"session.open">;
  private sourceRuntime!: AgentSession;

  async open() {
    this.root = await realpath(await mkdtemp(join(tmpdir(), "pi-chat-agent-worktrees-")));
    this.source = join(this.root, "source");
    this.target = join(this.root, "feature checkout");
    const agent = join(this.root, "agent");
    await mkdir(this.source);
    await mkdir(agent);
    const git = (...args: string[]) => execFileSync("git", ["-C", this.source, ...args], { stdio: "pipe" });
    git("init", "-b", "main");
    git("-c", "user.name=Pi Fixture", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "--allow-empty", "-m", "initial");
    git("worktree", "add", "-b", "fixture-feature", this.target);
    await writeFile(join(this.source, ".git", "info", "exclude"), ".pi/\n");
    await mkdir(join(this.target, ".pi", "prompts"), { recursive: true });
    await writeFile(join(this.target, ".pi", "prompts", "fixture-review.md"), "Review fixture PR $1 only.\n");
    await writeFile(join(agent, "settings.json"), JSON.stringify({ cacheWarming: "off", compaction: { enabled: false } }));
    vi.stubEnv("PI_CODING_AGENT_DIR", agent);
    const create = (await vi.importActual<typeof import("@earendil-works/pi-coding-agent")>("@earendil-works/pi-coding-agent")).createAgentSessionFromServices;
    vi.mocked(createAgentSessionFromServices).mockImplementation(async options => {
      const runtime = await create(options);
      if (runtime.session.sessionManager.getCwd() === this.source) this.sourceRuntime = runtime.session;
      await this.stubModel(runtime.session);
      return runtime;
    });
    this.server = await createPiServer({
      pluginCatalog: [{ id: "worktrees", name: "Worktrees", description: "Test worktree tools", host: true, web: false, defaultEnabled: true, load: async () => ({ createPlugin }) }],
      catalogue: { homeDirectory: null, sessionsDirectory: join(agent, "sessions"), metadataFile: join(agent, "projects.json") },
    });
    this.server.httpServer.listen(0, "127.0.0.1");
    await once(this.server.httpServer, "listening");
    this.wire = await v2Socket(this.server);
    await this.wire.initialize();
    this.wire.send("session.create", "open", { projectPath: this.source });
    const opened = await this.wire.response("open");
    if (!opened.ok) throw new Error(opened.error.message);
    this.origin = operationSchemas["session.create"].result.parse(opened.result);
  }

  async discussFeature() {
    this.wire.send("message.send", "planning", { message: "Planning detail to preserve" }, this.origin.snapshot.sessionId);
    await this.waitForTurn("planning");
  }

  async requestSessionMove() { await this.approve("move", "Move to the worktree"); }
  async requestPrReview() {
    await this.approve("review", "Review PR #42 in a separate session");
    await this.waitForTurn("review");
  }

  async requestInvalidSessionMove() {
    this.wire.send("message.send", "invalid-move", { message: "Move to a non-worktree folder" }, this.origin.snapshot.sessionId);
    await this.waitForTurn("invalid-move");
  }

  async disableWorktreesDuringMove() {
    const promptId = await this.requestConfirmation("move", "Move to the worktree");
    await this.setWorktreesEnabled(false);
    await this.answerConfirmation(promptId);
    await this.waitForTurn("move");
    await this.shouldRejectMove("Worktrees is no longer active.");
  }

  async setWorktreesEnabled(enabled: boolean) {
    const action = enabled ? "enable" : "disable";
    this.wire.send(`plugin.${action}`, action, { pluginId: "worktrees" });
    expect(await this.wire.response(action)).toMatchObject({ ok: true });
  }

  async callStaleMoveTool() {
    this.wire.send("message.send", "stale-move", { message: "Move to the worktree" }, this.origin.snapshot.sessionId);
    await this.waitForTurn("stale-move");
  }

  async reloadPlanningSession(requestId: string) {
    this.wire.send("session.reload", requestId, {}, this.origin.snapshot.sessionId);
    await this.waitForTurn(requestId);
  }

  shouldOfferWorktreeTools(available: boolean) {
    const names = this.sourceRuntime.getAllTools().map(tool => tool.name);
    for (const name of ["worktree_list", "worktree_create", "worktree_merge", "worktree_remove", "worktree_move_session", "worktree_start_session"]) {
      expect(names.includes(name), name).toBe(available);
    }
    expect(Boolean(this.sourceRuntime.extensionRunner.getCommand("worktree"))).toBe(available);
  }

  async shouldCompleteWorktreeSubcommands(names: string[]) {
    this.wire.send("command.complete", "worktree-complete", { commandName: "worktree", argumentPrefix: "" }, this.origin.snapshot.sessionId);
    const response = await this.wire.response("worktree-complete");
    if (!response.ok) throw new Error(response.error.message);
    const completion = operationSchemas["command.complete"].result.parse(response.result);
    expect(completion.items.map(item => item.value)).toEqual(names);
  }

  async openCleanup() {
    const sessionId = this.origin.snapshot.sessionId;
    this.wire.send("message.send", "cleanup", { message: "/worktree cleanup" }, sessionId);
    const frame = await this.wire.wait(frame => frame.type === "event" && frame.event === "prompt.list.changed"
      && frame.sessionId === sessionId && frame.data.prompts.some(prompt => prompt.kind === "select" && prompt.title.startsWith("Clean up worktrees")));
    if (frame.type !== "event" || frame.event !== "prompt.list.changed") throw new Error("Expected cleanup selector");
    const selection = frame.data.prompts.find(prompt => prompt.kind === "select");
    expect(selection).toMatchObject({ options: ["[x] fixture-feature", "Review cleanup", "Cancel cleanup"] });
    return selection!.id;
  }

  async reviewCleanup(selectionId: string) {
    const sessionId = this.origin.snapshot.sessionId;
    this.wire.send("prompt.answer", "review-cleanup", { promptId: selectionId, result: { cancelled: false, value: "Review cleanup" } }, sessionId);
    expect(await this.wire.response("review-cleanup")).toMatchObject({ ok: true });
    const frame = await this.wire.wait(frame => frame.type === "event" && frame.event === "prompt.list.changed"
      && frame.sessionId === sessionId && frame.data.prompts.some(prompt => prompt.kind === "confirm" && prompt.title === "Review worktree cleanup"));
    if (frame.type !== "event" || frame.event !== "prompt.list.changed") throw new Error("Expected cleanup confirmation");
    return frame.data.prompts.find(prompt => prompt.kind === "confirm")!.id;
  }

  async finishCleanup(promptId: string, confirmed: boolean) {
    this.wire.send("prompt.answer", "finish-cleanup", { promptId, result: { cancelled: false, value: confirmed } }, this.origin.snapshot.sessionId);
    expect(await this.wire.response("finish-cleanup")).toMatchObject({ ok: true });
    await this.waitForTurn("cleanup");
  }

  async pauseWorktreeDeletion() {
    const actual = await vi.importActual<typeof import("node:child_process")>("node:child_process");
    let release!: () => void;
    const paused = new Promise<void>(resolve => { release = resolve; });
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const execute = (...args: unknown[]) => Reflect.apply(actual.execFile, undefined, args);
    vi.mocked(execFile).mockImplementation((...args: unknown[]) => {
      const command = args[1];
      if (!Array.isArray(command) || command[0] !== "worktree" || command[1] !== "remove" || !command.includes(this.target)) return execute(...args);
      void paused.then(() => execute(...args));
      entered();
      return new ChildProcess();
    });
    return { started, release };
  }

  async shouldChatDuringCleanup() {
    const sessionId = this.origin.snapshot.sessionId;
    await this.wire.wait(frame => frame.type === "event" && frame.event === "presentation.changed" && frame.sessionId === sessionId
      && JSON.stringify(frame.data).includes("Cleanup 1/1"));
    this.wire.send("session.list", "cleanup-inventory");
    expect(await this.wire.response("cleanup-inventory")).toMatchObject({ ok: true, result: { sessions: [expect.objectContaining({ sessionId, status: "idle" })] } });
    this.wire.send("message.send", "chat-during-cleanup", { message: "Can we keep planning?" }, sessionId);
    const finished = await this.wire.wait(frame => frame.type === "event" && frame.event === "operation.finished" && frame.data.requestId === "chat-during-cleanup");
    expect(finished).toMatchObject({ data: { outcome: "completed" } });
    await this.shouldKeepWorktree(true, true);
  }

  async shouldRejectDuplicateCleanup() {
    const sessionId = this.origin.snapshot.sessionId;
    this.wire.send("message.send", "duplicate-cleanup", { message: "/worktree cleanup" }, sessionId);
    await this.wire.wait(frame => frame.type === "event" && frame.event === "notification.created" && frame.sessionId === sessionId
      && frame.data.message === "Cleanup is already running for this repository.");
    await this.waitForTurn("duplicate-cleanup");
  }

  async openSessionInCleanupTarget() {
    this.wire.send("session.create", "open-cleanup-target", { projectPath: this.target });
    expect(await this.wire.response("open-cleanup-target")).toMatchObject({ ok: true });
  }

  async shouldSkipWorktreeWithOpenSession() {
    await this.wire.wait(frame => frame.type === "event" && frame.event === "notification.created" && frame.sessionId === this.origin.snapshot.sessionId
      && frame.data.message.includes("Close sessions in this worktree before removing it."));
    await this.shouldKeepWorktree(true, true);
  }

  async shouldFinishCleanup() {
    await this.wire.wait(frame => frame.type === "event" && frame.event === "notification.created" && frame.sessionId === this.origin.snapshot.sessionId
      && frame.data.message.startsWith("Cleanup finished: removed 1 worktree"));
    await this.wire.wait(frame => frame.type === "event" && frame.event === "presentation.changed" && frame.sessionId === this.origin.snapshot.sessionId
      && !frame.data.widgets.some(widget => widget.key === "worktree-cleanup"));
    await this.shouldKeepWorktree(false, false);
  }

  async shouldKeepWorktree(kept: boolean, keepBranch: boolean) {
    if (kept) await expect(access(this.target)).resolves.toBeUndefined();
    else await expect(access(this.target)).rejects.toMatchObject({ code: "ENOENT" });
    const branches = execFileSync("git", ["-C", this.source, "branch", "--list", "fixture-feature"], { encoding: "utf8" });
    expect(branches.includes("fixture-feature")).toBe(keepBranch);
    await expect(access(this.source)).resolves.toBeUndefined();
  }

  async shouldRejectMove(message: string) {
    await this.wire.wait(frame => frame.type === "event" && frame.event === "tool.updated"
      && frame.data.tool.status === "error" && frame.data.tool.outputText?.includes(message) === true);
  }

  private async approve(id: string, message: string) {
    await this.answerConfirmation(await this.requestConfirmation(id, message));
  }

  private async requestConfirmation(id: string, message: string): Promise<string> {
    this.wire.send("message.send", id, { message }, this.origin.snapshot.sessionId);
    const pending = await this.wire.wait(frame => frame.type === "event" && frame.event === "prompt.list.changed" && frame.sessionId === this.origin.snapshot.sessionId && frame.data.prompts.some(prompt => prompt.kind === "confirm"));
    if (pending.type !== "event" || pending.event !== "prompt.list.changed") throw new Error("Expected a confirmation");
    return pending.data.prompts.find(prompt => prompt.kind === "confirm")!.id;
  }

  private async answerConfirmation(promptId: string) {
    this.wire.send("prompt.answer", "approve", { promptId, result: { cancelled: false, value: true } }, this.origin.snapshot.sessionId);
    expect(await this.wire.response("approve")).toMatchObject({ ok: true });
  }

  async shouldContinuePlanningInWorktree() {
    const event = await this.wire.wait(frame => frame.type === "event" && frame.event === "session.replaced");
    if (event.type !== "event" || event.event !== "session.replaced") throw new Error("Expected session replacement");
    expect(event.data).toMatchObject({ previousSessionId: this.origin.snapshot.sessionId, snapshot: { projectPath: this.target } });
    expect(JSON.stringify(event.data.snapshot)).toContain("Planning detail to preserve");
    const sessionId = event.data.snapshot.sessionId;
    this.wire.send("message.send", "continued", { message: "Where are we now?" }, sessionId);
    await this.wire.wait(frame => frame.type === "event" && frame.event === "message.finalized" && frame.sessionId === sessionId && frame.data.message.text === `Working directory: ${this.target}`);
  }

  async shouldStayInPlanningSession() {
    this.wire.send("session.list", "inventory");
    const response = await this.wire.response("inventory");
    expect(response).toMatchObject({ ok: true, result: { sessions: [expect.objectContaining({ sessionId: this.origin.snapshot.sessionId, projectPath: this.source })] } });
    expect(this.wire.messages.some(frame => frame.type === "event" && frame.event === "session.replaced")).toBe(false);
  }

  shouldRejectNonWorktreeDestination() {
    expect(this.wire.messages).toContainEqual(expect.objectContaining({ event: "tool.updated", data: expect.objectContaining({ tool: expect.objectContaining({ status: "error", outputText: expect.stringContaining("existing linked worktree") }) }) }));
    expect(this.wire.messages.some(frame => frame.type === "event" && frame.event === "session.replaced")).toBe(false);
    expect(this.wire.messages.some(frame => frame.type === "event" && frame.event === "prompt.list.changed" && frame.data.prompts.length > 0)).toBe(false);
  }

  async shouldRunSeparatePrReview() {
    const event = await this.wire.wait(frame => frame.type === "event" && frame.event === "message.finalized" && frame.sessionId !== this.origin.snapshot.sessionId && frame.data.message.role === "user" && frame.data.message.text.trim() === "Review fixture PR 42 only.");
    if (event.type !== "event" || event.event !== "message.finalized") throw new Error("Expected a review prompt");
    const snapshot = await this.wire.wait(frame => frame.type === "event" && frame.event === "session.snapshot" && frame.sessionId === event.sessionId
      && frame.data.runtime.status === "idle" && frame.data.messages.some(message => message.role === "assistant"));
    expect(snapshot).toMatchObject({ data: { projectPath: this.target } });
    expect(JSON.stringify(snapshot)).not.toContain("Planning detail to preserve");
    this.wire.send("session.list", "inventory");
    expect(await this.wire.response("inventory")).toMatchObject({ ok: true, result: { sessions: expect.arrayContaining([expect.objectContaining({ sessionId: this.origin.snapshot.sessionId }), expect.objectContaining({ sessionId: event.sessionId })]) } });
  }

  async dispose() {
    try { await this.server?.close(); }
    finally {
      vi.mocked(createAgentSessionFromServices).mockReset();
      vi.mocked(execFile).mockReset();
      vi.unstubAllEnvs();
      if (this.root) await rm(this.root, { recursive: true, force: true, maxRetries: 3 });
    }
  }

  private async waitForTurn(requestId: string) {
    await this.wire.wait(frame => frame.type === "event" && frame.event === "operation.finished" && frame.data.requestId === requestId && frame.data.outcome === "completed");
  }

  private async stubModel(session: AgentSession) {
    const model = session.modelRuntime.getModel("anthropic", "claude-sonnet-4-6")!;
    await session.modelRuntime.setRuntimeApiKey("anthropic", "test-no-network");
    session.agent.state.model = model;
    session.agent.streamFunction = async (_model, context) => {
      const last = context.messages.at(-1);
      const user = last?.role === "user" && Array.isArray(last.content) ? last.content.find(part => part.type === "text")?.text : undefined;
      const invalid = user === "Move to a non-worktree folder";
      const tool = invalid || user === "Move to the worktree" ? "worktree_move_session" : user === "Review PR #42 in a separate session" ? "worktree_start_session" : undefined;
      const message = {
        role: "assistant" as const,
        content: tool ? [{ type: "toolCall" as const, id: `call-${tool}`, name: tool, arguments: { path: invalid ? join(this.root, "agent") : this.target, ...(tool === "worktree_start_session" ? { kickoff: "/fixture-review 42" } : {}) } }]
          : [{ type: "text" as const, text: `Working directory: ${session.sessionManager.getCwd()}` }],
        api: model.api, provider: model.provider, model: model.id,
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: tool ? "toolUse" as const : "stop" as const, timestamp: Date.now(),
      };
      return {
        async *[Symbol.asyncIterator]() { yield { type: "done" as const, reason: message.stopReason, message }; },
        result: async () => message,
      } as unknown as Awaited<ReturnType<typeof session.agent.streamFunction>>;
    };
  }
}
