import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { insightsContract, type Finding, type LocalOverview, type PreparedEpisode } from "../../insights-contract.js";
import { createInsightsReview } from "../insights-review.js";

const date = "2026-04-15";
const period = { start: "2026-04-01", end: "2026-04-30", daily: Array<number>(30).fill(0) };
const overview: LocalOverview = { generatedAt: 0, ruleVersion: "1", projects: [], current: period, previous: period,
  today: { date: "2026-05-01", count: 0 }, replies: [] };
const model = { provider: "fake", model: "m", rubric: "1" };
const missed: Pick<Finding, "outcome" | "pattern"> = { outcome: "Missed requirement", pattern: "Wrong scope" };
const all = { project: null };
const filters = { ...all, worktree: null, session: null, page: 1 };
const label = (id: string) => ({ id, label: id });
function episode(id: string, text = `Still broken: ${id}`, project = "p", worktree = "w", session = id): PreparedEpisode {
  return { id, date, title: id, project: label(project), worktree: label(worktree), session: label(session),
    source: `file:///test/${id}.jsonl`, evidence: [{ role: "user", text }] };
}
function unwrap<T>(result: { ok: true; value: T } | { ok: false; message: string }): T {
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

let root: string;
let dbPath: string;
let episodes: PreparedEpisode[];
const services: ReturnType<typeof createInsightsReview>[] = [];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "insights-review-"));
  dbPath = join(root, "private", "insights.sqlite");
  episodes = [episode("a"), episode("b")];
});
afterEach(() => {
  for (const service of services.splice(0)) service.close();
  rmSync(root, { recursive: true, force: true });
});
function fixture(clock = () => 1) {
  const scan = vi.fn(async () => ({ overview, episodes }));
  const provider = { describe: vi.fn<() => Promise<typeof model | null>>(async () => model),
    submit: vi.fn<Parameters<typeof createInsightsReview>[0]["provider"]["submit"]>(async () => missed) };
  const open = () => {
    const service = createInsightsReview({ dbPath, scan, provider, clock });
    services.push(service);
    return service;
  };
  return { open, scan, provider };
}
type Handlers = ReturnType<typeof createInsightsReview>["handlers"];
async function approve(handlers: Handlers) {
  const preview = unwrap(await handlers.prepare(all));
  expect(preview.id).not.toBeNull();
  return unwrap(await handlers.approve({ id: preview.id! }));
}
async function waitForComplete(handlers: Handlers) {
  await vi.waitFor(async () => expect(unwrap(await handlers.review(all)).job?.status).toBe("complete"));
}

test("previews and cancellation never submit; approval is one-shot and uses the frozen packet", async () => {
  const { open, provider } = fixture();
  const { handlers } = open();
  await handlers.review(all);
  let preview = unwrap(insightsContract.methods.prepare.output.parse(await handlers.prepare(all)));
  expect(preview.episodes).toEqual(episodes);
  expect(await handlers.cancel({ id: preview.id! })).toEqual({ ok: true, value: null });
  expect((await handlers.approve({ id: preview.id! })).ok).toBe(false);
  expect(provider.submit).not.toHaveBeenCalled();

  preview = unwrap(await handlers.prepare(all));
  const id = preview.id!;
  preview.model!.model = "unapproved";
  preview.episodes[0]!.evidence[0]!.text = "unapproved";
  episodes[0]!.evidence[0]!.text = "changed in scan";
  provider.describe.mockResolvedValue({ ...model, rubric: "2" });
  expect(unwrap(await handlers.approve({ id })).status).toBe("running");
  expect((await handlers.approve({ id })).ok).toBe(false);
  await vi.waitFor(() => expect(provider.submit).toHaveBeenCalledTimes(2));
  expect(provider.submit).toHaveBeenNthCalledWith(1, model, [{ role: "user", text: "Still broken: a" }], expect.any(AbortSignal));
});

test("an expired preview cannot dispatch provider calls", async () => {
  let now = 1;
  const { open, provider } = fixture(() => now);
  const { handlers } = open();
  const preview = unwrap(await handlers.prepare(all));
  now += 5 * 60_000;
  expect((await handlers.approve({ id: preview.id! })).ok).toBe(false);
  expect(provider.submit).not.toHaveBeenCalled();
});

test("persists successful verdicts independently, including non-findings, without storing evidence", async () => {
  const { open, provider } = fixture();
  episodes = [episode("a"), episode("b"), episode("c", "Thanks!")];
  provider.submit.mockRejectedValueOnce(new Error("untrusted transcript error"))
    .mockResolvedValueOnce(missed).mockResolvedValueOnce({ outcome: "Clarification", pattern: null });
  const first = open();
  await approve(first.handlers);
  await vi.waitFor(async () => expect(unwrap(await first.handlers.review(all)).job).toMatchObject({
    status: "complete", total: 3, completed: 2, failed: 1,
  }));
  first.close();

  expect(statSync(join(root, "private")).mode & 0o777).toBe(0o700);
  expect(statSync(dbPath).mode & 0o777).toBe(0o600);
  const bytes = readFileSync(dbPath);
  expect(bytes.includes("Wrong scope")).toBe(true);
  expect(bytes.includes("Still broken: b")).toBe(false);
  expect(bytes.includes("untrusted transcript error")).toBe(false);
  expect(bytes.includes("file:///test/b.jsonl")).toBe(false);
  provider.describe.mockResolvedValue(null);
  const { handlers } = open();
  expect(unwrap(await handlers.review(all))).toMatchObject({ available: false, eligible: 3, reviewed: 2, findings: 1,
    outcomes: [{ project: label("p"), counts: [1, 0, 1, 0, 0] }], patterns: [] });
  expect(unwrap(await handlers.findings(filters)).items.map(item => item.episode.id)).toEqual(["b"]);
  expect(unwrap(await handlers.evidence({ id: "b" }))).toEqual(episodes[1]!.evidence);
  expect((await handlers.evidence({ id: "c" })).ok).toBe(false);
  expect((await handlers.prepare(all)).ok).toBe(false);
  expect(provider.submit).toHaveBeenCalledTimes(3);
});

test("close interrupts the active job, drops pending consent, and never resends work on reopen", async () => {
  const { open, provider } = fixture();
  let finish!: (value: typeof missed) => void;
  provider.submit.mockResolvedValueOnce(missed).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const first = open();
  const job = await approve(first.handlers);
  await vi.waitFor(() => expect(provider.submit).toHaveBeenCalledTimes(2));
  expect((await first.handlers.prepare(all)).ok).toBe(false);
  first.close();
  expect(provider.submit.mock.calls[1]![2].aborted).toBe(true);
  finish(missed);

  const second = open();
  expect(unwrap(await second.handlers.review(all))).toMatchObject({ reviewed: 1, job: { ...job, status: "interrupted", completed: 1 } });
  const preview = unwrap(await second.handlers.prepare(all));
  expect(preview.episodes.map(entry => entry.id)).toEqual(["b"]);
  expect(preview.reused).toBe(1);
  second.close();
  expect((await open().handlers.approve({ id: preview.id! })).ok).toBe(false);
  expect(provider.submit).toHaveBeenCalledTimes(2);
});

test("opening a database left with a running job marks it interrupted without resending", async () => {
  const { open, provider } = fixture();
  const first = open();
  await first.handlers.review(all);
  first.close();
  const job = { id: "67b98df0-5d4b-476a-af41-8de0c8278190", total: 4, completed: 1, failed: 1 };
  const db = new DatabaseSync(dbPath);
  try {
    db.prepare("INSERT INTO jobs (id, status, started, total, completed, failed) VALUES (?, 'running', 1, ?, ?, ?)")
      .run(job.id, job.total, job.completed, job.failed);
  } finally { db.close(); }

  const { handlers } = open();
  expect(unwrap(await handlers.review(all)).job).toEqual({ ...job, status: "interrupted" });
  expect(provider.submit).not.toHaveBeenCalled();
});

test("retains cached variants but only reuses exact evidence, stable identity, and the same model and rubric", async () => {
  const { open, provider } = fixture();
  episodes = [episode("a")];
  const { handlers } = open();
  await approve(handlers);
  await waitForComplete(handlers);
  expect(unwrap(await handlers.prepare(all))).toMatchObject({ id: null, reused: 1, episodes: [] });

  provider.describe.mockResolvedValue({ ...model, rubric: "2" });
  expect(unwrap(await handlers.prepare(all))).toMatchObject({ reused: 0, episodes });
  expect(unwrap(await handlers.review(all)).reviewed).toBe(1);
  provider.submit.mockRejectedValueOnce(new Error("unavailable"));
  await approve(handlers);
  await waitForComplete(handlers);
  expect(unwrap(await handlers.review(all))).toMatchObject({ reviewed: 1, job: { completed: 0, failed: 1 } });
  await approve(handlers);
  await waitForComplete(handlers);
  expect(unwrap(await handlers.findings(filters)).items[0]?.model.rubric).toBe("2");

  provider.describe.mockResolvedValue(model);
  expect(unwrap(await handlers.prepare(all))).toMatchObject({ id: null, reused: 1 });
  episodes = [episode("a", "Still broken: a ")];
  expect((await handlers.evidence({ id: "a" })).ok).toBe(false);
  expect(unwrap(await handlers.review(all)).reviewed).toBe(0);
  expect(unwrap(await handlers.prepare(all))).toMatchObject({ reused: 0, episodes });
  episodes = [episode("b", "Still broken: a")];
  expect(unwrap(await handlers.prepare(all))).toMatchObject({ reused: 0, episodes });
  episodes = [episode("a")];
  expect(unwrap(await handlers.evidence({ id: "a" }))).toEqual(episodes[0]!.evidence);
  expect(provider.submit).toHaveBeenCalledTimes(3);
});

test("samples at most 40 deterministically, favoring problems but including ordinary and unclear episodes", async () => {
  const { open, provider } = fixture();
  episodes = Array.from({ length: 60 }, (_, i) => episode(`e${i.toString().padStart(2, "0")}`,
    i < 48 ? "Still broken" : i < 54 ? "Looks good!" : "Could it include a title?"));
  episodes.push({ ...episode("outside"), date: "2026-05-01" });
  const { handlers } = open();
  const first = unwrap(await handlers.prepare(all));
  episodes.reverse();
  const second = unwrap(await handlers.prepare(all));

  expect(first.episodes).toEqual(second.episodes);
  expect(first.episodes).toHaveLength(40);
  expect(first.episodes.filter(entry => entry.evidence[0]?.text === "Still broken")).toHaveLength(30);
  expect(first.episodes.filter(entry => entry.evidence[0]?.text === "Looks good!")).toHaveLength(5);
  expect(first.episodes.filter(entry => entry.evidence[0]?.text === "Could it include a title?")).toHaveLength(5);
  expect(unwrap(await handlers.review(all)).eligible).toBe(60);
  expect((await handlers.approve({ id: first.id! })).ok).toBe(false);
  expect(provider.submit).not.toHaveBeenCalled();
});

test("summarizes recurring corrections and paginates actionable findings with cascading filters", async () => {
  const { open } = fixture();
  episodes = [...Array.from({ length: 28 }, (_, i) => episode(`a${i.toString().padStart(2, "0")}`, "Still broken", "p", "w", "s")),
    episode("b", "Still broken", "p", "x"), episode("c", "Still broken", "q", "w")];
  const { handlers } = open();
  await approve(handlers);
  await waitForComplete(handlers);

  expect(unwrap(await handlers.review(all))).toMatchObject({ eligible: 30, reviewed: 30, findings: 30,
    outcomes: [{ project: label("p"), counts: [29, 0, 0, 0, 0] }, { project: label("q"), counts: [1, 0, 0, 0, 0] }],
    patterns: [{ label: "Wrong scope", count: 30, worktrees: 3 }] });
  const scoped = { ...filters, project: "p", worktree: "w", session: "s" };
  expect(unwrap(await handlers.findings(scoped))).toMatchObject({ count: 28, pageSize: 25,
    options: { projects: [label("p"), label("q")], worktrees: [label("w"), label("x")], sessions: [label("s")] } });
  expect(unwrap(await handlers.findings({ ...scoped, page: 2 })).items.map(item => item.episode.id)).toEqual(["a25", "a26", "a27"]);
  expect(unwrap(await handlers.findings({ ...scoped, page: 3 })).items).toEqual([]);
  expect(unwrap(await handlers.findings({ ...scoped, project: "q" })).count).toBe(0);
});

test("a failed scan preserves the last coverage but does not serve stale evidence or leak an error", async () => {
  const { open, scan, provider } = fixture();
  const { handlers } = open();
  await approve(handlers);
  await waitForComplete(handlers);

  scan.mockRejectedValue(new Error("untrusted local transcript error"));
  provider.describe.mockRejectedValue(new Error("untrusted provider error"));
  expect(unwrap(await handlers.review(all))).toMatchObject({ available: false, message: "Unable to scan local episodes.",
    eligible: 2, reviewed: 2, findings: 2 });
  expect(await handlers.prepare(all)).toEqual({ ok: false, message: "Unable to scan local episodes." });
  expect(await handlers.evidence({ id: "a" })).toEqual({ ok: false, message: "Unable to scan local episodes." });
  expect(provider.submit).toHaveBeenCalledTimes(2);
});

test("a storage failure is safe and can recover without sending anything", async () => {
  mkdirSync(dbPath, { recursive: true, mode: 0o700 });
  const { open, provider } = fixture();
  const { handlers } = open();
  expect(unwrap(await handlers.review(all))).toMatchObject({ available: false, eligible: 2 });
  expect((await handlers.prepare(all)).ok).toBe(false);
  expect(provider.submit).not.toHaveBeenCalled();
  rmSync(join(root, "private"), { recursive: true });
  expect(unwrap(await handlers.prepare(all)).episodes).toHaveLength(2);
});
