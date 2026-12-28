// @vitest-environment jsdom
import { MantineProvider } from "@mantine/core";
import type { PiClient } from "@manuelselch/pi-sdk";
import type { PluginUIHost } from "@manuelselch/pi-sdk/plugins";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { InsightsHandlers } from "../../insights-contract.js";
import { reviewPlugin } from "../index.js";

const project = { id: "sample", label: "Sample project" };
const projects = [{ id: "last", label: "Zulu" }, project, { id: "first", label: "alpha" }];
const worktree = { id: "tree", label: "Report worktree" };
const session = { id: "session", label: "Report session" };
const episode = { id: "episode", title: "Report revised", date: "2026-04-04", project, worktree, session, source: "file:///example.jsonl" };
const evidence = [{ role: "user" as const, text: "Use the\n  exact original." }];
const model = { provider: "Example provider", model: "review/model", rubric: "rubric-v1" };
const id = "029a28ec-35dd-4791-9af0-383ceb8ddcdd";
const running = { id, status: "running" as const, total: 1, completed: 0, failed: 0 };
const counts = { available: true, message: null, eligible: 3, reviewed: 2, findings: 1, outcomes: [], patterns: [], job: null };
const ok = <T,>(value: T) => ({ ok: true as const, value });

test("shows repository-level recommendations and approval evidence independently of Jev", async () => {
  const driver = new InsightsDriver();
  driver.reportUnavailable();
  driver.open();
  await driver.checkImprovements();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

class InsightsDriver {
  private feedback: "kept" | "dismissed" | null = null;
  private methods = {
    investigations: vi.fn<InsightsHandlers["investigations"]>().mockResolvedValue(ok([])),
    decide: vi.fn<InsightsHandlers["decide"]>().mockResolvedValue(ok("Accepted")),
    local: vi.fn<InsightsHandlers["local"]>().mockResolvedValue(ok({ generatedAt: 0, ruleVersion: "1", projects,
      current: { start: "2026-04-01", end: "2026-04-30", daily: Array(30).fill(2) },
      previous: { start: "2026-03-02", end: "2026-03-31", daily: Array(30).fill(1) }, today: { date: "2026-05-01", count: 4 },
      replies: [{ action: "Reported a check", counts: [1, 0, 0, 3, 0] }],
    })),
    review: vi.fn<InsightsHandlers["review"]>().mockResolvedValue(ok(counts)),
    analysis: vi.fn<InsightsHandlers["analysis"]>().mockImplementation(async () => ok({ start: "2026-04-01", end: "2026-04-30", policyVersion: "test", storageWarning: null,
      coverage: { projects: 2, sessions: 2, worktrees: 2, prompts: 60, followUps: 4, reviewed: 2, diagnostics: 3 }, projects: [{
      project,
      improvements: [{ id: "suggestion:compact-ui", kind: "Prompt", title: "Compact UI", user: "Asked to shorten the copy", agent: "Added two descriptions", next: "Keep one label", checked: "Checked the current mockup", sessions: 2, episodes: 3, feedback: this.feedback,
        evidence: [{ id: episode.id, session, worktree, source: episode.source, request: "Create a mockup", assistant: "Mockup is ready", reply: "Remove the extra copy" }] }],
      approvals: [{ feature: "UI controls and dialogs", direct: 2, afterDiscussion: 1, revisedAndApproved: 3, revisedNotApproved: 1, open: 1, observed: 8, examples: [] }],
    }, {
      project: { id: "last", label: "Zulu" }, improvements: [],
      approvals: [{ feature: "UI controls and dialogs", direct: 3, afterDiscussion: 0, revisedAndApproved: 1, revisedNotApproved: 2, open: 0, observed: 6,
        examples: [{ id: "second", session, worktree, source: episode.source, request: "Try a dialog", assistant: "Ready", reply: "Approved", decision: "approved" }] }],
    }] })),
    feedback: vi.fn<InsightsHandlers["feedback"]>().mockImplementation(async ({ value }) => { this.feedback = value; return ok(null); }),
    prepare: vi.fn<InsightsHandlers["prepare"]>().mockResolvedValue(ok({ id, reused: 2, model, episodes: [{ ...episode, evidence }] })),
    cancel: vi.fn<InsightsHandlers["cancel"]>().mockResolvedValue(ok(null)),
    approve: vi.fn<InsightsHandlers["approve"]>().mockResolvedValue(ok(running)),
    findings: vi.fn<InsightsHandlers["findings"]>().mockImplementation(async filters => ok({ count: 2, pageSize: 1,
      items: [{ episode, model, outcome: "Missed requirement", pattern: "Missing scope" }],
      options: { projects: [project], worktrees: filters.project ? [worktree] : [], sessions: filters.worktree ? [session] : [] },
    })),
    evidence: vi.fn<InsightsHandlers["evidence"]>().mockResolvedValue(ok(evidence)),
  };
  private client = { plugin: () => this.methods } as unknown as PiClient;
  private host: PluginUIHost = {
    connected: true, activeSessionId: session.id, sessions: [], request: invoke => invoke(this.client),
    createSession: async () => { throw new Error("Unexpected navigation"); },
    focusSession: vi.fn(), focusComposer: vi.fn(), openQuickSwitcher: vi.fn(),
    useOverlayFocus: () => ({ returnFocus: false, onExitTransitionEnd: vi.fn() }),
  };
  private view?: ReturnType<typeof render>;

  open(active = true) {
    const ui = reviewPlugin.web!();
    const [panel] = ui.contributions ?? [];
    if (panel?.placement !== "side-panel" || panel.label !== "Session Insights" || ui.contributions?.length !== 1)
      throw new Error("Expected a single Session Insights contribution");
    const view = <MantineProvider env="test"><ui.Provider host={this.host}>
      <panel.Component active={active} renderToolbar={actions => actions}
        RefreshAction={({ label, onRefresh, disabled }) => <button aria-label={`Toolbar: ${label}`} onClick={onRefresh} disabled={disabled} />} />
    </ui.Provider></MantineProvider>;
    if (this.view) this.view.rerender(view);
    else this.view = render(view);
  }
  reload() { this.view?.unmount(); this.view = undefined; this.open(); }
  async checkInvestigation() {
    const item = { id: "dialog-test", project, title: "Simplify dialog dismissal", summary: "Repeated controls", counter: "Other dialogs use Cancel", change: "Keep one visible option", targetPercent: 10, minimum: 10,
      metric: { manual: "Duplicated controls", failures: 4, events: 12 }, baseline: { start: "2026-04-01", end: "2026-04-30", failures: 4, events: 12 }, after: null,
      evidence: [{ id: "first", date: "2026-04-12", session: "a", worktree: "dialog", excerpt: "Already a close button" }] };
    const event = { date: "2026-05-01", stage: "Proposed" as const };
    this.methods.investigations.mockResolvedValueOnce(ok([{ ...item, stage: "Proposed", history: [event] }])).mockResolvedValue(ok([{ ...item, stage: "Accepted", history: [event, { ...event, stage: "Accepted" }] }]));
    this.open();
    expect(await screen.findByText(item.title)).toBeTruthy();
    await this.click("Evidence (1)");
    expect(screen.getByText("Already a close button")).toBeTruthy();
    await this.click("Accept proposal");
    expect(this.methods.decide).toHaveBeenCalledWith({ id: item.id, revision: 1, project: project.id, action: "accept" });
    expect(await screen.findByRole("button", { name: "Mark implemented" })).toBeTruthy();
    expect(this.methods.approve).not.toHaveBeenCalled();
    const tracking = { ...item, stage: "Tracking" as const, implemented: event.date,
      history: [event, { ...event, stage: "Accepted" as const }, { ...event, stage: "Tracking" as const, note: "Removed duplicate" }] };
    this.methods.decide.mockResolvedValue(ok("Tracking"));
    this.methods.investigations.mockResolvedValue(ok([tracking]));
    await this.click("Mark implemented");
    fireEvent.change(screen.getByLabelText("What changed today?"), { target: { value: "Removed duplicate" } });
    await this.click("Save");
    expect(this.methods.decide).toHaveBeenLastCalledWith({ id: item.id, revision: 2, project: project.id, action: "implement", note: "Removed duplicate" });
    expect(await screen.findByText(/10 more observations needed/)).toBeTruthy();
    await this.click("Evaluate");
    expect(screen.getByText("Failures since change")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
  }
  async checkImprovements() {
    fireEvent.click(screen.getByRole("tab", { name: "Recommendations" }));
    const area = within(await screen.findByRole("region", { name: "Improvements for Sample project" }));
    expect(area.getByText("2 independent sessions / 3 episodes")).toBeTruthy();
    const approvals = within(screen.getByRole("region", { name: "Mockup approvals" }));
    expect(area.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/Detected mockup review cycles/)).toBeNull();
    expect(approvals.getByRole("columnheader", { name: "Revised and approved" })).toBeTruthy();
    expect(approvals.getAllByRole("cell").map(cell => cell.textContent)).toEqual(["5", "1", "4", "3", "1", "14"]);
    fireEvent.click(approvals.getByRole("button", { name: "UI controls and dialogs" }));
    expect(approvals.getByText(/^Zulu \//)).toBeTruthy();
    await act(async () => { fireEvent.click(area.getByRole("button", { name: "Evidence" })); });
    expect(area.getByText("Remove the extra copy")).toBeTruthy();
    await act(async () => { fireEvent.click(area.getByRole("button", { name: "Keep for review" })); });
    expect(this.methods.feedback).toHaveBeenCalledWith({ project: project.id, signal: "suggestion:compact-ui", value: "kept" });
    await act(async () => { fireEvent.click(screen.getByText("Kept")); });
    expect(await screen.findByRole("button", { name: "Return to review" })).toBeTruthy();
  }
  deferReview() {
    const response = deferred<Awaited<ReturnType<InsightsHandlers["review"]>>>();
    this.methods.review.mockReturnValueOnce(response.promise);
    return response;
  }
  reportUnavailable() { this.methods.review.mockResolvedValue(ok({ ...counts, available: false, message: "Provider unavailable" })); }
  reportRunning() { this.methods.review.mockResolvedValue(ok({ ...counts, job: running })); }
  reportComplete() { this.methods.review.mockResolvedValue(ok({ ...counts, reviewed: 3, job: { ...running, status: "complete", completed: 1 } })); }
  loseApprovalReply() { this.methods.approve.mockRejectedValueOnce(new Error("Disconnected")); }
  async click(label: string) { await act(async () => { fireEvent.click(screen.getByRole("button", { name: label })); }); }
  async filter(label: string, value: string) {
    await act(async () => { fireEvent.click(screen.getByRole("combobox", { name: label })); });
    await act(async () => { fireEvent.click(screen.getByRole("option", { name: value })); });
  }
  async tick(ms: number) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
  async finishReview(read: ReturnType<InsightsDriver["deferReview"]>) { await act(async () => { read.resolve(ok({ ...counts, job: running })); }); }
  async shouldFindProjectsByName() {
    const selector = await screen.findByRole<HTMLInputElement>("combobox", { name: "Project" });
    await act(async () => { selector.focus(); });
    expect([selector.selectionStart, selector.selectionEnd]).toEqual([0, "All projects".length]);
    expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(["All projects", "alpha", "Sample project", "Zulu"]);
    await act(async () => { fireEvent.change(selector, { target: { value: "unknown" } }); });
    expect(screen.getByText("No projects found")).toBeTruthy();
    await act(async () => { fireEvent.change(selector, { target: { value: "AMP" } }); });
    expect(screen.getAllByRole("option").map(option => option.textContent)).toEqual(["Sample project"]);
    await act(async () => { fireEvent.click(screen.getByRole("option", { name: "Sample project" })); });
    expect(this.methods.local).toHaveBeenLastCalledWith({ project: project.id, refresh: false });
  }
  async shouldShowCounts() {
    this.diagnostics();
    expect(await screen.findByText("60")).toBeTruthy();
    expect(screen.getByText(/4 of 60 prompts matched/)).toBeTruthy();
  }
  diagnostics() { fireEvent.click(screen.getByRole("tab", { name: "Diagnostics" })); }
  async shouldShowCoverage(value: string) { this.diagnostics(); expect(await screen.findByText(value)).toBeTruthy(); }
  shouldShowConsent() {
    const dialog = within(screen.getByRole("dialog", { name: "Review before sending" }));
    expect(dialog.getByText(model.provider)).toBeTruthy();
    expect(dialog.getByText(model.model)).toBeTruthy();
    expect(dialog.getByText(model.rubric)).toBeTruthy();
    expect(dialog.getByText(evidence[0]!.text, { normalizer: value => value }).textContent).toBe(evidence[0]!.text);
    expect(this.methods.approve).not.toHaveBeenCalled();
  }
  shouldCancelWithoutSending() {
    expect(this.methods.cancel).toHaveBeenCalledExactlyOnceWith({ id });
    expect(this.methods.approve).not.toHaveBeenCalled();
  }
  shouldSendOnce() { expect(this.methods.approve).toHaveBeenCalledExactlyOnceWith({ id }); }
  shouldNotOverlapReads() { expect(this.methods.review).toHaveBeenCalledTimes(2); }
  async shouldShowRunning() { this.diagnostics(); expect(await screen.findByText(/Reviewing episodes/)).toBeTruthy(); }
  async shouldShowFindingsPage() {
    expect(await screen.findByRole("heading", { name: "Findings" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(this.methods.evidence).not.toHaveBeenCalled();
  }
  shouldUseCascadingFilters() {
    expect(this.methods.findings).toHaveBeenLastCalledWith({ project: project.id, worktree: worktree.id, session: session.id, page: 1 });
  }
  shouldUseNextPage() { expect(this.methods.findings).toHaveBeenLastCalledWith({ project: project.id, worktree: worktree.id, session: session.id, page: 2 }); }
  shouldShowEvidence() {
    expect(this.methods.evidence).toHaveBeenCalledExactlyOnceWith({ id: episode.id });
    expect(screen.getByText(evidence[0]!.text, { normalizer: value => value })).toBeTruthy();
  }
}

vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
vi.stubGlobal("matchMedia", (media: string) => ({
  matches: false, media, addListener: vi.fn(), removeListener: vi.fn(),
  addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
}));
afterEach(() => { cleanup(); vi.useRealTimers(); });
let app: InsightsDriver;
beforeEach(() => { app = new InsightsDriver(); });

test("opens on investigations and accepts a proposal separately from implementation", async () => {
  await app.checkInvestigation();
});

test("finds projects by typing in the alphabetically sorted selector", async () => {
  app.open();
  await app.shouldShowCounts();
  await app.shouldFindProjectsByName();
});

test("local counts are shown while saved episode status is still pending", async () => {
  app.deferReview();
  app.open();

  await app.shouldShowCounts();
});

test("an unavailable provider preserves local counts and saved episode coverage", async () => {
  app.reportUnavailable();
  app.open();

  await app.shouldShowCounts();
  await app.shouldShowCoverage("2/3");
  await app.shouldShowCoverage("Provider unavailable");
});

test("closing consent discards the exact prepared evidence without sending a review", async () => {
  app.open();
  await app.shouldShowCoverage("2/3");

  await app.click("Review new episodes");
  app.shouldShowConsent();

  await app.click("Close consent");
  app.shouldCancelWithoutSending();
});

test("switching tabs with consent open discards it without sending", async () => {
  app.open();
  await app.shouldShowCoverage("2/3");
  await app.click("Review new episodes");

  app.open(false);

  app.shouldCancelWithoutSending();
});

test("approval is not resent and durable work is recovered after reload", async () => {
  app.open();
  await app.shouldShowCoverage("2/3");
  app.reportRunning();
  app.loseApprovalReply();

  await app.click("Review new episodes");
  await app.click("Approve review");
  app.open(false);
  app.reload();

  await app.shouldShowRunning();
  app.shouldSendOnce();
});

test("review polling waits for the previous read and refreshes saved counts off tab", async () => {
  vi.useFakeTimers();
  app.open();
  app.diagnostics();
  await app.tick(0);
  const read = app.deferReview();

  await app.click("Review new episodes");
  await app.click("Approve review");
  app.open(false);
  await app.tick(7000);
  app.shouldNotOverlapReads();

  await app.finishReview(read);
  app.reportComplete();
  await app.tick(7000);
  app.open();
  await app.tick(0);
  expect(screen.getByText("3/3")).toBeTruthy();
  app.shouldSendOnce();
});

test("browse stays in the panel with cascading filters, pagination, and on-demand evidence", async () => {
  app.open();
  await app.shouldShowCoverage("2/3");

  await app.click("Browse findings (1)");
  await app.shouldShowFindingsPage();
  await app.filter("Project", project.label);
  await app.filter("Worktree", worktree.label);
  await app.filter("Session", session.label);
  app.shouldUseCascadingFilters();

  await app.click("2");
  app.shouldUseNextPage();
  await app.click("Show evidence for Report revised");
  app.shouldShowEvidence();

  await app.click("Back to overview");
  await app.shouldShowCounts();
});

test("episode review remains available under Diagnostics", async () => {
  app.open();
  app.diagnostics();

  expect(await screen.findByRole("button", { name: "Review new episodes" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Worktree review" })).toBeNull();
});
