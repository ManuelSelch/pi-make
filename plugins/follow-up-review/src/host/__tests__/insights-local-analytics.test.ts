import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { insightsContract } from "../../insights-contract.js";
import { createInsightsSource } from "../insights-local.js";
import { createInsightsHost } from "../insights-host.js";

const at = (month: number, day: number, hours = 12) => new Date(2026, month - 1, day, hours).valueOf();
const now = at(5, 1);
const msg = (id: string, parentId: string | null, role: string, content: unknown, timestamp: unknown = at(4, 12)) =>
  ({ type: "message", id, parentId, timestamp: at(4, 2), message: { role, content, timestamp } });
let root: string;
let agentDir: string;
let cwd: string;

beforeEach(async () => {
  root = await mkdtemp(join(process.cwd(), ".insights-test-"));
  agentDir = join(root, "agent");
  cwd = join(root, "sample project");
  await mkdir(cwd);
  vi.stubEnv("PI_CODING_AGENT_SESSION_DIR", "");
  vi.stubEnv("PI_STATS_SESSION_DIRS", "");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(root, { recursive: true, force: true });
});

async function session(file: string, id: string, entries: unknown[], workingDir = cwd, parentSession?: string) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, [JSON.stringify({ type: "session", id, cwd: workingDir, parentSession }), ...entries.map(entry => JSON.stringify(entry)), "{partial"].join("\n"));
}
const standard = (name: string) => join(agentDir, "sessions", name + ".jsonl");
const local = (clock = () => now) => createInsightsSource({ agentDir, clock });
const sum = (items: number[]) => items.reduce((total, item) => total + item, 0);
const git = (directory: string, ...args: string[]) => execFileSync("git", ["-C", directory, ...args], { stdio: "pipe" });

test("counts a copied operation once, associates results by branch and excludes raw tool data", async () => {
  const result = msg("result", "call", "toolResult", "Script error: SyntaxError: Bad control character in string literal in JSON PRIVATE_RESULT");
  const tool = { ...result, message: { ...result.message, toolName: "codemode", toolCallId: "status", isError: true } };
  const entries = [
    msg("ask", null, "user", "Inspect status"),
    msg("call", "ask", "assistant", [{ type: "toolCall", name: "codemode", id: "status", arguments: { code: "JSON.parse(await tools.pipeline_status({})); // PRIVATE_SCRIPT" } }]),
    tool, { ...tool, id: "wrong-branch", parentId: "ask" },
  ];
  await session(standard("original"), "original", entries);
  await session(standard("fork"), "copy", entries, cwd, standard("original"));
  const { traces, attempts } = await local().scan(null);
  expect(traces.map(row => row.code)).toEqual(["pipeline-json"]);
  expect(attempts.map(row => row.operation)).toEqual(["pipeline-json"]);
  expect(attempts[0]?.diagnostic).toBe("pipeline-json");
  expect(JSON.stringify({ traces, attempts })).not.toMatch(/PRIVATE_/);
});

test("counts recorded user messages in two complete local calendar windows and today to now", async () => {
  await session(standard("calendar"), "dates", [
    msg("too-old", null, "user", "Old", at(3, 1, 23)),
    msg("p-start", null, "user", [], at(3, 2, 0)),
    msg("dst-day", null, "user", "DST", at(3, 8, 23)),
    msg("p-end", null, "user", "Previous", new Date(at(3, 31, 23)).toISOString()),
    msg("c-start", null, "user", "Image", at(4, 1, 0)),
    msg("c-end", null, "user", "Current", at(4, 30, 23)),
    msg("today", null, "user", "Today", at(5, 1, 0)),
    msg("future", null, "user", "Future", now + 1),
    msg("assistant", null, "assistant", "Looks like a request", now),
    { ...msg("bad-date", null, "user", "No valid timestamp", "invalid"), timestamp: null },
    msg("entry-date", null, "user", "Entry fallback", "invalid"),
  ]);

  const { overview, episodes } = await local().scan(null);

  expect(overview.current).toMatchObject({ start: "2026-04-01", end: "2026-04-30" });
  expect(overview.previous).toMatchObject({ start: "2026-03-02", end: "2026-03-31" });
  expect(overview.previous.daily).toHaveLength(30);
  expect([overview.previous.daily[0], overview.previous.daily[6], overview.previous.daily[29], sum(overview.previous.daily)]).toEqual([1, 1, 1, 3]);
  expect([overview.current.daily[0], overview.current.daily[1], overview.current.daily[29], sum(overview.current.daily)]).toEqual([1, 1, 1, 3]);
  expect(overview.today).toEqual({ date: "2026-05-01", count: 1 });
  expect(episodes).toEqual([]);
  expect(insightsContract.methods.local.output.parse({ ok: true, value: overview })).toEqual({ ok: true, value: overview });
});

test("merges linked Git worktrees and scopes before deduplicating copied history", async () => {
  git(cwd, "init", "-q");
  git(cwd, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "--allow-empty", "-qm", "fixture");
  const worktree = join(root, "linked");
  git(cwd, "worktree", "add", "--detach", worktree);
  const nested = join(worktree, "nested");
  await mkdir(nested);
  const missing = join(root, ".worktrees", "old-project", "removed-branch", "src");
  const shared = [msg("ask", null, "user", "Add a heading"), msg("answer", "ask", "assistant", "Implemented the heading."), msg("reply", "answer", "user", "Looks good")];
  await session(standard("z original"), "main", shared);
  await session(standard("a linked"), "linked", [...shared, msg("next", "answer", "user", "Could you move it above the report?")], nested, standard("z original"));
  await session(standard("b historical"), "historical", shared, missing, standard("z original"));
  const source = local();

  const all = await source.scan(null);
  const project = all.overview.projects.find(item => item.label === "sample project")!;
  const historical = all.overview.projects.find(item => item.label === "old-project")!;
  const scoped = await source.scan(project.id);
  const deleted = await source.scan(historical.id);

  expect(all.overview.projects).toHaveLength(2);
  expect(all.overview.projects).toEqual(scoped.overview.projects);
  expect([sum(all.overview.current.daily), sum(scoped.overview.current.daily), sum(deleted.overview.current.daily)]).toEqual([3, 3, 2]);
  expect(scoped.overview.replies[1]?.counts).toEqual([1, 0, 1, 0, 0]);
  expect(scoped.episodes).toHaveLength(2);
  const main = scoped.episodes.find(item => item.session.id === "main")!;
  const linked = scoped.episodes.find(item => item.session.id === "linked")!;
  expect(main.worktree.label).toBe("sample project");
  expect(linked.worktree.label).toBe("linked");
  expect(main.worktree.id).not.toBe(linked.worktree.id);
  expect(deleted.episodes[0]?.id).toBe(main.id);
  expect(deleted.episodes[0]?.project).toEqual(historical);
  expect(deleted.episodes[0]?.worktree.label).toBe("removed-branch");
  expect(main.source).toMatch(/z%20original\.jsonl#L4$/);
  expect(sum((await source.scan("unknown")).overview.current.daily)).toBe(0);

  await rm(standard("z original"));
  const surviving = await source.scan(project.id);

  expect(surviving.episodes.map(episode => episode.id)).toEqual(scoped.episodes.map(episode => episode.id));
  expect(surviving.episodes.find(episode => episode.id === main.id)?.session.id).toBe("linked");
});

test("merges retired sibling worktrees without changing their episode IDs", async () => {
  git(cwd, "init", "-q");
  const retired = join(root, "sample project-worktrees", "removed-branch", "src");
  await session(standard("retired"), "retired", [
    msg("ask", null, "user", "Fix it"), msg("answer", "ask", "assistant", "Implemented the fix."), msg("reply", "answer", "user", "Looks good"),
  ], retired);
  const result = await local().scan(null);
  expect(result.overview.projects.map(item => item.label)).toEqual(["sample project"]);
  expect(result.episodes[0]).toMatchObject({ worktree: { label: "removed-branch" }, project: { label: "sample project" } });
});

test("tracks mockup revisions on their branch and ignores generated task setup as a review reply", async () => {
  await session(standard("mockup"), "session", [
    msg("ask", null, "user", "Mock up the command menu"),
    msg("draft", "ask", "assistant", "Mockup ready. Please review the mockup."),
    msg("revision", "draft", "user", "Looks good, but remove the description."),
    msg("setup", "draft", "user", "Work on the assigned task in this worktree only. Implement and test."),
    msg("redraft", "revision", "assistant", "Mockup ready. The description is gone."),
    msg("accept", "redraft", "user", "Approved. Implement."),
    msg("other-branch", "draft", "user", "What happens when I hit Escape?"),
  ]);
  const { observations, overview } = await local().scan(null);
  expect(sum(overview.current.daily)).toBe(5);
  expect(observations.map(row => row.proposal?.decision)).toEqual([undefined, "revision", "approved", "question"]);
  expect(observations[2]?.proposal).toMatchObject({ id: observations[1]?.proposal?.id, revised: true });
  expect(observations[3]?.proposal).toMatchObject({ id: observations[2]?.proposal?.id, revised: false });
  expect(observations[3]?.matched).toBe(false);
});

test("saves only repository-specific recommendations backed by separate current sessions", async () => {
  vi.stubEnv("PI_CODING_AGENT_DIR", agentDir);
  vi.stubEnv("PI_CHAT_SESSION_INSIGHTS_DB", join(root, "insights.sqlite"));
  const at = Date.now() - 3 * 24 * 60 * 60 * 1000;
  const other = join(root, "other project");
  await mkdir(other);
  git(cwd, "init", "-q");
  git(other, "init", "-q");
  const turn = async (id: string, dir: string) => session(standard(id), id, [
    msg(`${id}-ask`, null, "user", "Update the session list", at),
    msg(`${id}-answer`, `${id}-ask`, "assistant", "Changed how session state updates. Focused checks passed.", at),
    msg(`${id}-reply`, `${id}-answer`, "user", "A stale session is still visible", at),
    msg(`${id}-answer2`, `${id}-reply`, "assistant", "Confirmed the stale row.", at),
    msg(`${id}-reply2`, `${id}-answer2`, "user", "The stale session still shows after reconnect", at),
  ], dir);
  await turn("a", cwd);
  await turn("b", cwd);
  await turn("outside", other);
  const host = createInsightsHost();
  try {
    const project = await host.projectFor(cwd), outside = await host.projectFor(other);
    expect(await host.handlers.analysis({ project })).toMatchObject({ ok: true, value: { projects: [] } });
    const candidates = await host.search(project, { terms: ["stale session"], limit: 8 });
    const [first, second] = candidates;
    if (!first || !second) throw new Error("Expected two repository sessions");
    expect(candidates).toHaveLength(2);
    const external = (await host.search(outside, { terms: ["stale session"], limit: 1 }))[0]!;
    const suggestion = { id: "suggestion:session-list-state", kind: "Automation" as const, title: "Test session inventory transitions", user: "Reported a stale session row", agent: "Changed the session list update path", next: "Exercise reconciling the visible row with the active session after a reconnect.", checked: "Reviewed the current list integration tests.", episodes: [first.id, second.id] };
    await expect(host.suggest(project, { ...suggestion, episodes: [first.id, external.id] })).rejects.toThrow("this repository");
    await expect(host.suggest(project, { ...suggestion, episodes: [first.id, first.id] })).rejects.toThrow("distinct");
    const alternative = (await host.search(project, { terms: ["still visible"], limit: 8 })).find(row => row.session.id === first.session.id)!;
    await expect(host.suggest(project, { ...suggestion, episodes: [first.id, alternative.id] })).rejects.toThrow("at least 2 sessions");
    await expect(host.suggest(project, suggestion)).resolves.toMatchObject({ sessions: 2 });
    expect(await host.handlers.feedback({ project, signal: suggestion.id, value: "kept" })).toMatchObject({ ok: true });
    host.close();
    const reopened = createInsightsHost();
    try {
      expect(await reopened.handlers.analysis({ project: outside })).toMatchObject({ ok: true, value: { projects: [] } });
      expect(await reopened.handlers.analysis({ project })).toMatchObject({ ok: true, value: { projects: [{ project: { id: project }, improvements: [{ id: suggestion.id, sessions: 2, feedback: "kept" }] }] } });
      await reopened.suggest(project, { ...suggestion, checked: "Updated the current repository review notes." });
      expect(await reopened.handlers.analysis({ project })).toMatchObject({ ok: true, value: { projects: [{ improvements: [{ id: suggestion.id, feedback: null }] }] } });
    } finally { reopened.close(); }
  } finally { host.close(); }
});

test("uses only actual intervening ancestry and emits bounded evidence ending at the observed reply", async () => {
  const text = "Use only fixtures. " + "x".repeat(2_000);
  const extraRows = Array.from({ length: 6 }, (_, index) => msg(`extra-${index}`, index ? `extra-${index - 1}` : "proposal", "assistant", "A background note"));
  await session(standard("branched"), "branch", [
    msg("ask", null, "user", [{ type: "text", text }, { type: "image", data: "PRIVATE_IMAGE" }]),
    msg("proposal", "ask", "assistant", [{ type: "thinking", thinking: "PRIVATE_THOUGHT" }, { type: "text", text: "Plan:\n1. Read the fixtures." }]),
    msg("incidental", "ask", "assistant", "That is helpful background."),
    msg("no-match", "incidental", "user", "That still does not work"),
    msg("approve", "proposal", "user", "Yes, go ahead"),
    msg("check-call", "approve", "assistant", [{ type: "toolCall", id: "call", name: "bash", arguments: { command: "npm test", secret: "PRIVATE_ARGUMENT" } }]),
    { type: "custom", id: "annotation", parentId: "check-call" },
    { ...msg("result", "annotation", "toolResult", "Failure: fixture not found"), message: { role: "toolResult", content: [{ type: "text", text: "Failure: fixture not found" }], toolCallId: "call", toolName: "bash" } },
    msg("problem", "result", "user", "The setup is still broken"),
    msg("orphan", "missing", "user", "Why did you do that?"),
    msg("next-day", "proposal", "user", "Why?", at(5, 1)),
    msg("prior-day", "proposal", "user", "Why?", at(3, 31)),
    msg("question", "proposal", "user", "Why does it use fixtures?"),
    ...extraRows,
    msg("unclear", "extra-5", "user", "The window is blue."),
    msg("unverified", "ask", "assistant", "Verification: not run"),
    msg("unverified-reply", "unverified", "user", "This is broken."),
    { ...msg("other-result", "incidental", "toolResult", "Failure: fixture not found"), message: { role: "toolResult", content: "An unrelated result", toolCallId: "call", toolName: "bash" } },
    msg("other-reply", "other-result", "user", "This is broken."),
  ]);

  const { overview, episodes, observations } = await local().scan(null);
  const approval = observations.find(row => row.reply === "Yes, go ahead")!;
  expect(observations.find(row => row.reply === "The setup is still broken")?.parentEpisode).toBe(approval.id);
  expect(observations.find(row => row.reply === "Why does it use fixtures?")?.parentEpisode).toBe(approval.parentEpisode);

  expect(overview.replies.map(row => row.counts)).toEqual([[1, 1, 0, 0, 1], [0, 0, 0, 0, 0], [0, 0, 0, 1, 0]]);
  expect(episodes).toHaveLength(4);
  const problem = episodes.find(episode => episode.evidence.at(-1)?.text === "The setup is still broken");
  expect(problem?.evidence).toEqual([
    { role: "user", text: "Yes, go ahead" },
    { role: "assistant", text: "Called bash" },
    { role: "toolResult", text: "Failure: fixture not found" },
    { role: "user", text: "The setup is still broken" },
  ]);
  expect(episodes.every(episode => episode.evidence[0]?.role === "user" && episode.evidence.at(-1)?.role === "user")).toBe(true);
  expect(JSON.stringify({ overview, episodes })).not.toMatch(/PRIVATE_|That still does not work|That is helpful background/);
  expect(episodes.some(episode => episode.evidence[0]?.text.length === 960)).toBe(true);
  const unclear = episodes.find(episode => episode.evidence.at(-1)?.text === "The window is blue.");
  expect(unclear?.evidence).toHaveLength(7);
  expect(unclear?.evidence[1]?.text).toBe("Plan:\n1. Read the fixtures.");
  expect(insightsContract.methods.prepare.output.parse({ ok: true, value: { id: null, reused: 0, model: null, episodes } })).toBeDefined();
});

test("scans Activity roots once, ignores artifacts and reuses the source across refresh and rollover", async () => {
  const extra = join(root, "extra");
  const child = join(root, "child");
  const override = join(root, "override");
  vi.stubEnv("PI_STATS_SESSION_DIRS", [extra, override].join(delimiter));
  vi.stubEnv("PI_CODING_AGENT_SESSION_DIR", override);
  await session(standard("standard"), "standard", [msg("standard", null, "user", "Today", now), msg("rewind", null, "user", "Older", at(2, 28))]);
  await session(join(extra, "nested", "extra.jsonl"), "extra", [msg("extra", null, "user", "Extra")]);
  await session(join(child, "run-1", "session.jsonl"), "subagent", [msg("subagent", null, "user", "Child")]);
  await session(join(override, "override.jsonl"), "override", [msg("override", null, "user", "Override")]);
  await session(standard("subagent-artifacts/skip"), "artifact", [msg("skip", null, "user", "Do not count")]);
  await writeFile(join(agentDir, "settings.json"), JSON.stringify({ subagents: { defaultSessionDir: child } }));
  let time = now;
  const source = local(() => time);

  const [first, concurrent] = await Promise.all([source.scan(null), source.scan(null, true)]);
  expect(first).toEqual(concurrent);
  expect([sum(first.overview.current.daily), first.overview.today.count]).toEqual([3, 1]);

  time = at(5, 2);
  await rm(join(override, "override.jsonl"));
  await session(join(extra, "nested", "extra.jsonl"), "extra", [msg("extra", null, "user", "Extra"), msg("new", "extra", "user", "New")]);
  const updated = await source.scan(null);

  expect([sum(updated.overview.current.daily), updated.overview.today.count, updated.overview.current.daily[29]]).toEqual([4, 0, 1]);
  expect(await source.scan(null, true)).toEqual(updated);

  time = at(4, 29);
  expect((await source.scan(null)).overview.previous.daily[0]).toBe(1);
});
