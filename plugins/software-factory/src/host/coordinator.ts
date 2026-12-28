import { randomUUID } from "node:crypto";
import type { Board, CheckSummary } from "../contract.js";
import { defaultWorkerLimit } from "./config.js";
import type { Report, Run } from "./state.js";

type Task = Board["queue"][number];
type Candidate = NonNullable<Run["candidate"]>;
type Phase = Board["active"][number]["phase"];
type Rules = { branch: string; todo: string; progress: string; review: string; done: string; factory: string; reviewer: string; retries: number; ciTimeoutMs: number; workerLimit?: number };
export interface Ports {
  runs: Run[];
  save(): Promise<void>;
  stopped?(): boolean;
  describe(): Rules;
  tracker: {
    queue(status: string, assignee: string): Promise<Task[]>;
    lookup(id: string): Promise<{ status: string; assigneeId: string | null }>;
    description(id: string): Promise<string>;
    move(id: string, status: string, currentStatus: string, assignee: string): Promise<void>;
    assign(id: string, assignee: string, status: string, currentAssignee: string): Promise<void>;
  };
  checkout(run: Run): Promise<string>;
  session(run: Run): Promise<{ sessionId: string; sessionPath?: string }>;
  archiveSession(path: string): Promise<void>;
  prompt(id: string, message: string, signal: AbortSignal, hidden?: boolean): Promise<void>;
  replyNotice(run: Run, message: string): Promise<void>;
  prepareCiRepair?(path: string): Promise<void>;
  integrate(run: Run): Promise<{ kind: "conflict" | "changed" | "rewritten" } | { kind: "ready"; candidate: Candidate }>;
  check(path: string, candidate: Candidate, run: Run, signal?: AbortSignal): Promise<{ ok: boolean; detail: string; summary: CheckSummary; configFingerprint: string } | { kind: "busy" | "changed" | "moved" | "scope" }>;
  candidateCurrent(path: string, candidate: Candidate): Promise<boolean>;
  stageBranch(path: string, candidate: Candidate, previous: string | undefined, signal?: AbortSignal): Promise<{ kind: "accepted"; branch: string } | { kind: "moved" | "remote-changed" }>;
  branchMatches(branch: string, sha: string): Promise<boolean>;
  push(path: string, candidate: Candidate, signal?: AbortSignal): Promise<"accepted" | "moved">;
  published(sha: string): Promise<boolean>;
  ci(sha: string, signal?: AbortSignal, branch?: string): Promise<{ outcome: "waiting" | "green" | "red" | "unavailable"; url?: string; detail?: string }>;
}
const visiblePhase: Partial<Record<Run["step"], Phase>> = {
  claim: "Queued", implement: "Working", merge: "Merge", check: "Local checks", stage: "Branch CI", approval: "Branch CI", push: "Push", ci: "CI on main", complete: "CI on main",
};
const runId = (run: Run) => run.attemptId ?? run.id;
const ended = (run: Run) => run.step === "done" || run.step === "cancelled";
const sameCandidate = (a: Candidate, b: Candidate) => a.sha === b.sha && a.base === b.base;
const verified = (run: Run) => run.candidate && run.localCheck?.summary && run.localCheck.configFingerprint && sameCandidate(run.candidate, run.localCheck);
const checkUnavailable = "The approved Pi pipeline could not run. Check its setup and approval.";
const checkBusy = "The local pipeline is still busy. Retry local checks after the other run finishes.";
const checkoutChanged = "The worktree changed after the candidate was saved. Inspect it before retrying.";
const busyWaitMs = 5 * 60_000;
const pausedReason = "Paused — continue in session.";
const acceptsReply = (issue: Run["issue"]) => issue === "question" || issue === "paused";
const currentBranch = (run: Run) => run.branchCheck?.sha === run.candidate?.sha ? run.branchCheck : undefined;
const canPause = (run: Run) => !ended(run) && !["ci", "complete", "cancelling"].includes(run.step);
const canRecheckCi = (run: Run) => run.step === "review" && run.reviewerOwns && !!run.candidate && !!run.ciRecovery;

function canRetryChecks(run: Run) {
  // The earlier pre-push handoff (including PIC-33) already stores this exact reason.
  return run.step === "review" && run.reviewerOwns === true && !!run.candidate && !!run.worktree &&
    (run.reason === checkUnavailable || run.reason === checkBusy);
}

function phaseFor(run: Run): Phase {
  if (run.answer) return "Working";
  if (canRetryChecks(run) || run.resumeTo === "check" || run.reason === checkoutChanged) return "Local checks";
  if (run.issue === "merge") return "Merge";
  if (run.ciRecovery === "branch") return "Branch CI";
  if (run.ciRecovery === "main" || run.resumeTo === "ci") return "CI on main";
  if (run.step === "approval" && !run.approval && currentBranch(run)?.status === "green") return "Approval";
  if (run.step === "resume" && run.resumeTo === "push") return "Push";
  return visiblePhase[run.step] ?? (run.ciUrl ? "CI on main" : run.turn === "merge" ? "Merge" : "Working");
}

const kickoff = "Work on the assigned task in this worktree only. Do not push, modify the factory configuration, or use credentials. Make and test the patch. Call factory_report once at the end with ready, a question for the user, or a blocker. Use this tool instead of interactive confirmation or questionnaire tools. If you ask a question, stop after the tool call.";

export function createCoordinator(ports: Ports) {
  let queue: Task[] = [];
  let available = true;
  let reloading = false;
  let storageFailed = false;
  // A registry has exactly one coordinator per GitHub target.
  let pushing = false;
  const workers = new Set<Run>();
  const busy = new Set<Run>();
  const deciding = new Set<Run>();
  const accepting = new Map<Run, Promise<void>>();
  const settling = new Set<Run>();
  const dispatches = new Map<Run, AbortController>();
  const retryAfter = new WeakMap<Run, number>();
  const rules = ports.describe();
  const workerLimit = rules.workerLimit ?? defaultWorkerLimit;
  const coolingDown = (run: Run) => (retryAfter.get(run) ?? 0) > Date.now();
  const resumingReply = (run: Run) => run.step === "resume" && !!run.answer;
  const needsTurn = (run: Run) => (run.step === "implement" && !run.inTurn) || resumingReply(run);
  const waiting = new Set<Run["step"]>(["done", "cancelled", "cancelling", "review", "blocked"]);

  // Reserve synchronously before the first await. Reports are part of an already-reserved turn.
  async function exclusive<T>(run: Run, operation: () => Promise<T>) {
    busy.add(run);
    try { return await operation(); }
    finally { busy.delete(run); }
  }
  const stopped = () => storageFailed || ports.stopped?.() === true;
  async function save() {
    try { await ports.save(); }
    catch (error) { storageFailed = true; available = false; throw error; }
  }
  const move = async (run: Run, step: Run["step"], fields: Partial<Run> = {}) => {
    if (ended(run) || (run.step === "cancelling" && step !== "cancelled")) return;
    Object.assign(run, fields, { step, since: Date.now() });
    await save();
  };
  const handoff = (run: Run, reason: string, issue: "question" | "paused" | "review" = "review") => move(run, "handoff", { reason, issue, inTurn: false });
  async function rejectReply(run: Run, reason: string, delivered = false) {
    await accepting.get(run);
    if (ended(run) || run.step === "cancelling") return;
    if (run.answer || delivered) await ports.replyNotice(run, `Factory could not resume with your reply: ${reason}`).catch(() => undefined);
    await move(run, "review", { issue: "review", reason, answer: undefined, inTurn: false });
  }
  const awaitingReply = (run: Run) => (run.inTurn && run.report?.kind === "question") ||
    (acceptsReply(run.issue) && (run.step === "handoff" || run.step === "blocked"));
  const acceptsSteering = (run: Run) => run.step === "approval" || (run.step === "review" && run.reviewerOwns) ||
    (!busy.has(run) && (run.step === "push" || (run.step === "resume" && run.resumeTo === "push")));
  async function stillOwned(run: Run) {
    const task = await ports.tracker.lookup(run.id);
    if (task.status === rules.progress && task.assigneeId === rules.factory) return true;
    await rejectReply(run, "The task status or assignee changed in Kaneo. No further work was dispatched.");
    return false;
  }
  async function repair(run: Run, issue: "merge" | "local" | "ci", request: string, failedCheck?: CheckSummary, ciRecovery?: "branch" | "main") {
    if (failedCheck) run.failedCheck = failedCheck;
    if (run.attempts >= rules.retries) {
      run.ciRecovery = ciRecovery;
      return handoff(run, `Repair limit reached. ${request}`);
    }
    const returnedFrom = issue === "merge" ? "Merge" : issue === "local" ? "Local checks" : ciRecovery === "branch" ? "Branch CI" : "CI on main";
    await move(run, run.reviewerOwns ? "resume" : "implement", {
      issue, returnedFrom, request, attempts: run.attempts + 1, turn: issue === "merge" ? "merge" : "implement",
      report: undefined, candidate: undefined, reviewId: undefined, ciRecovery: undefined,
    });
  }
  async function ciHandoff(run: Run, scope: "branch" | "main", reason: string) {
    if (scope === "branch" && run.branchCheck) run.branchCheck.status = "failed";
    run.ciRecovery = scope;
    await handoff(run, reason);
  }
  async function stageCandidate(run: Run, signal: AbortSignal) {
    if (!run.candidate || !run.worktree || !verified(run)) return handoff(run, "No verified candidate to push for branch CI.");
    const candidate = run.candidate;
    let staged: Awaited<ReturnType<Ports["stageBranch"]>>;
    try { staged = await ports.stageBranch(run.worktree, candidate, run.branchCheck?.sha, signal); }
    catch (error) {
      if (signal.aborted || stopped()) return;
      if (Date.now() - run.since < rules.ciTimeoutMs) throw error;
      return handoff(run, "Could not confirm the push to the feature branch. Inspect the remote before continuing.");
    }
    if (signal.aborted || stopped()) return;
    if (staged.kind === "moved") return move(run, "merge");
    if (staged.kind !== "accepted") return handoff(run, "The remote feature branch changed. Nothing was overwritten.");
    await move(run, run.approval ? "approval" : "handoff", {
      branchCheck: { branch: staged.branch, sha: candidate.sha, status: "running", started: Date.now() },
      reviewId: run.approval ? undefined : randomUUID(), issue: run.approval ? undefined : "approval",
    });
  }
  async function observeBranch(run: Run, signal: AbortSignal) {
    const branch = currentBranch(run);
    if (!branch || !run.candidate) return handoff(run, "No matching feature branch CI record. Recheck the candidate before continuing.");
    if (branch.status === "running") {
      if (Date.now() - branch.started >= rules.ciTimeoutMs) return ciHandoff(run, "branch", "Feature branch CI did not report a green result before the deadline.");
      const result = await ports.ci(branch.sha, signal, branch.branch);
      if (signal.aborted || stopped() || run.step !== "approval") return;
      const urlChanged = !!result.url && result.url !== branch.url;
      if (urlChanged) branch.url = result.url;
      if (result.outcome === "unavailable") return ciHandoff(run, "branch", "Feature branch CI did not complete successfully.");
      if (result.outcome === "red") {
        branch.status = "failed";
        return repair(run, "ci", `CI on feature branch commit ${branch.sha} failed. CI: ${branch.url ?? "read the configured GitHub Actions run"}.\n\n${result.detail ?? ""}`, undefined, "branch");
      }
      if (result.outcome === "green") branch.status = "green";
      if (result.outcome !== "waiting" || urlChanged) await save();
    }
    if (branch.status === "green" && run.approval && !run.paused)
      return run.reviewerOwns ? move(run, "resume", { resumeTo: "push" }) : move(run, "push");
  }
  async function act(run: Run, signal: AbortSignal) {
    const interrupted = () => stopped() || signal.aborted;
    if (interrupted()) return;
    const tracker = ports.tracker;
    switch (run.step) {
      case "claim": {
        let task = await tracker.lookup(run.id);
        if (interrupted()) return;
        // An explicit restart may reclaim a cancelled review; automatic claims never do.
        if (run.attemptId && task.status === rules.review && task.assigneeId === rules.reviewer) {
          await tracker.assign(run.id, rules.factory, rules.review, rules.reviewer);
          if (interrupted()) return;
          task = await tracker.lookup(run.id);
          if (interrupted()) return;
        }
        if (task.assigneeId !== rules.factory || ![rules.todo, rules.progress, ...(run.attemptId ? [rules.review] : [])].includes(task.status)) {
          ports.runs.splice(ports.runs.indexOf(run), 1); await save(); return;
        }
        if (task.status !== rules.progress) await tracker.move(run.id, rules.progress, task.status, rules.factory);
        return move(run, "implement");
      }
      case "handoff": {
        const task = await tracker.lookup(run.id);
        if (interrupted()) return;
        if (task.status === rules.progress && task.assigneeId === rules.factory) {
          await tracker.move(run.id, rules.review, rules.progress, rules.factory);
        } else if (task.status !== rules.review) {
          return rejectReply(run, "The task changed before the handoff could be recorded.");
        }
        const current = await tracker.lookup(run.id);
        if (interrupted()) return;
        if (current.status === rules.review && current.assigneeId === rules.factory) await tracker.assign(run.id, rules.reviewer, rules.review, rules.factory);
        else if (current.status !== rules.review || current.assigneeId !== rules.reviewer)
          return rejectReply(run, "The reviewer or status changed in Kaneo.");
        return move(run, acceptsReply(run.issue) ? run.answer ? "resume" : "blocked" : run.issue === "approval" ? "approval" : "review", { reviewerOwns: true });
      }
      case "resume": {
        const current = await tracker.lookup(run.id);
        if (interrupted()) return;
        if (!run.reviewerOwns || ![rules.review, rules.progress].includes(current.status) || ![rules.reviewer, rules.factory].includes(current.assigneeId ?? ""))
          return rejectReply(run, "The task changed while awaiting review.");
        if (current.assigneeId === rules.reviewer) await tracker.assign(run.id, rules.factory, current.status, rules.reviewer);
        const verified = await tracker.lookup(run.id);
        if (interrupted()) return;
        if (verified.assigneeId !== rules.factory || ![rules.review, rules.progress].includes(verified.status))
          return rejectReply(run, "The task changed while resuming.");
        if (verified.status === rules.review) await tracker.move(run.id, rules.progress, rules.review, rules.factory);
        return move(run, run.resumeTo ?? "implement", { resumeTo: undefined, reviewerOwns: false, reason: undefined, issue: !run.answer && run.turn === "merge" ? "merge" : undefined });
      }
      case "complete": {
        const task = await tracker.lookup(run.id);
        if (interrupted()) return;
        if (task.status !== rules.done) {
          if (task.status !== rules.progress || task.assigneeId !== rules.factory) return stillOwned(run).then(() => undefined);
          await tracker.move(run.id, rules.done, rules.progress, rules.factory);
        }
        return move(run, "done", { archivePending: run.sessionPath ? true : undefined });
      }
      case "approval": {
        if (run.reviewerOwns) {
          const task = await tracker.lookup(run.id);
          if (interrupted() || run.step !== "approval") return;
          if (task.status !== rules.review || task.assigneeId !== rules.reviewer)
            return rejectReply(run, "The task changed in Kaneo. Nothing further was published.");
        } else if (!await stillOwned(run) || interrupted()) return;
        return observeBranch(run, signal);
      }
      case "blocked": case "review": case "done": case "cancelling": case "cancelled": return;
    }
    if (!await stillOwned(run) || interrupted()) return;
    switch (run.step) {
      case "implement": {
        if (run.inTurn) {
          if (run.report?.kind === "question") return handoff(run, "The Pi session has a question for you.", "question");
          return handoff(run, pausedReason, "paused");
        }
        const answer = run.answer;
        try {
          const path = await ports.checkout(run);
          run.worktree = path;
          if (interrupted()) return;
          if (run.returnedFrom === "CI on main" && !answer) await ports.prepareCiRepair?.(path);
          if (interrupted()) return;
          const session = await ports.session(run);
          Object.assign(run, session);
          if (interrupted()) return;
          run.taskBrief ??= `Kaneo task ${run.ticket}: ${run.title}\n\n${await tracker.description(run.id)}`;
          const request = answer
            ? `Continue the current task in this session using the user's reply below. Chat feedback or mockup approval is not authorization to publish.\n\n${answer}`
            : run.request ?? run.taskBrief;
          const scope = run.approval ? `\n\nThis Factory Run is already approved. Stay within the original task scope below and the reviewed files. If the repair needs broader scope, report a blocker instead of expanding the change, even if chat feedback proposes additional work.\n\n${run.taskBrief}` : "";
          if (interrupted()) return;
          Object.assign(run, { inTurn: true, report: undefined, answer: undefined });
          await save();
          if (interrupted()) return;
          await ports.prompt(session.sessionId, `${kickoff}\n\n${request}${scope}`, signal, ...(answer ? [true] as const : []));
        } catch {
          if (interrupted()) return;
          if (run.inTurn && !run.report) return handoff(run, pausedReason, "paused");
          const reason = "The Pi session or checkout could not complete its turn. Inspect the worktree and session.";
          if (answer || run.answer) return rejectReply(run, reason, !!answer);
          return handoff(run, reason);
        }
        if (interrupted()) return;
        const report = run.report as Report | undefined;
        if (!report) return handoff(run, pausedReason, "paused");
        if (report.kind === "question") return handoff(run, "The Pi session has a question for you.", "question");
        if (report.kind === "blocker") return handoff(run, report.detail);
        return move(run, "merge", { inTurn: false, report: undefined, request: undefined });
      }
      case "merge": {
        let result: Awaited<ReturnType<Ports["integrate"]>>;
        try { result = await ports.integrate(run); }
        catch { if (!interrupted()) await handoff(run, "Could not integrate the candidate with the configured target branch."); return; }
        if (interrupted()) return;
        if (result.kind === "changed") return handoff(run, checkoutChanged);
        if (result.kind === "rewritten") return handoff(run, "The target branch history was rewritten. Inspect the worktree before continuing.");
        if (result.kind === "conflict") return repair(run, "merge", "Resolve the existing merge conflicts in the factory worktree and finish the merge without discarding main's changes. Then report ready for fresh checks.");
        if (result.kind === "ready") return move(run, "check", { candidate: result.candidate, issue: undefined, turn: undefined, returnedFrom: undefined });
        return;
      }
      case "check": {
        if (!run.worktree || !run.candidate) return handoff(run, "The integrated candidate is missing.");
        let result: Awaited<ReturnType<Ports["check"]>>;
        try { result = await ports.check(run.worktree, run.candidate, run, signal); }
        catch { if (!interrupted()) await handoff(run, checkUnavailable); return; }
        if (interrupted()) return;
        if ("kind" in result && result.kind === "busy") {
          if (run.pipelineBusySince === undefined) {
            run.pipelineBusySince = Date.now();
            await save();
          } else if (Date.now() - run.pipelineBusySince >= busyWaitMs) {
            await handoff(run, checkBusy);
          }
          return;
        }
        run.pipelineBusySince = undefined;
        if ("kind" in result) {
          if (result.kind === "moved") return move(run, "merge");
          if (result.kind === "scope") return handoff(run, "The repair changed files outside the reviewed scope. Nothing further was pushed.");
          return handoff(run, checkoutChanged);
        }
        if (!result.ok) return repair(run, "local", `Local checks failed before push. Fix the issue and report ready.\n\n${result.detail}`, result.summary);
        const localCheck = { ...run.candidate, summary: result.summary, configFingerprint: result.configFingerprint };
        await move(run, "stage", { localCheck, failedCheck: undefined });
        if (!interrupted()) return stageCandidate(run, signal);
        return;
      }
      case "stage": return stageCandidate(run, signal);
      case "push": {
        if (!run.worktree || !run.candidate || !run.approval)
          return handoff(run, "This Factory Run has no publish approval. Nothing further was pushed.");
        if (run.paused) return;
        if (!verified(run)) return move(run, "check");
        const branch = currentBranch(run);
        if (!branch || branch.status !== "green") return move(run, "stage");
        if (!await ports.branchMatches(branch.branch, run.candidate.sha)) {
          if (await ports.published(run.candidate.sha)) return move(run, "ci", { ciStarted: Date.now(), ciUrl: undefined });
          return handoff(run, "The remote feature branch changed after CI. Nothing further was published.");
        }
        if (interrupted() || run.paused) return;
        let result: Awaited<ReturnType<Ports["push"]>>;
        try { result = await ports.push(run.worktree, run.candidate, signal); }
        catch (error) {
          if (interrupted()) return;
          if (Date.now() - run.since < rules.ciTimeoutMs) throw error;
          if (!interrupted()) await handoff(run, "Could not confirm a fast-forward push to the target branch. Inspect the remote before retrying.");
          return;
        }
        if (interrupted()) return;
        if (result === "moved") return move(run, "merge");
        return move(run, "ci", { ciStarted: Date.now(), ciUrl: undefined });
      }
      case "ci": {
        if (!run.candidate) return handoff(run, "The pushed candidate is missing.");
        if (Date.now() - (run.ciStarted ?? Date.now()) >= rules.ciTimeoutMs) return ciHandoff(run, "main", "CI on main did not report a green result before the deadline.");
        const result = await ports.ci(run.candidate.sha, signal);
        if (interrupted()) return;
        if (result.url && run.ciUrl !== result.url) { run.ciUrl = result.url; await save(); }
        if (result.outcome === "green") return move(run, "complete");
        if (result.outcome === "unavailable") return ciHandoff(run, "main", "CI on main did not complete successfully.");
        if (result.outcome === "red") return repair(run, "ci", `CI on the published commit ${run.candidate.sha} failed. Fix it without discarding later changes from main. CI: ${result.url ?? "read the configured GitHub Actions run"}.\n\n${result.detail ?? ""}`, undefined, "main");
      }
    }
  }
  async function settleCancellation(run: Run) {
    if (stopped() || run.step !== "cancelling" || busy.has(run) || settling.has(run)) return;
    if (run.confirmPush && [...settling].some(other => other.confirmPush)) return;
    settling.add(run);
    try {
      await accepting.get(run);
      if (stopped()) return;
      if (run.answer) await ports.replyNotice(run, "Factory could not resume with your reply: the run was cancelled.").catch(() => undefined);
      const pushOutcome = run.ciStarted === undefined ? undefined : "published";
      if (run.confirmPush && run.candidate) {
        const published = await ports.published(run.candidate.sha).catch(() => undefined);
        if (published === undefined || stopped()) return; // Stay pending and retry without holding the worker.
        await move(run, "cancelled", { pushOutcome: published ? "published" : "not-published", confirmPush: undefined, inTurn: false });
        return;
      }
      await move(run, "cancelled", { pushOutcome, inTurn: false, answer: undefined });
    } catch { /* save() makes a failed repository store unavailable. */ }
    finally { settling.delete(run); }
  }
  const canArchive = (run: Run) => run.step === "done" && run.archivePending && !!run.sessionPath &&
    !busy.has(run) && !coolingDown(run);

  async function archiveCompletedSession(run: Run) {
    const path = run.sessionPath;
    if (stopped() || !path || !canArchive(run)) return;
    await exclusive(run, async () => {
      try {
        await ports.archiveSession(path);
        run.archivePending = undefined;
        await save();
      } catch {
        // Archiving is follow-up work. Neither a busy session nor a failed archive reopens the run.
        if (!stopped()) retryAfter.set(run, Date.now() + 30_000);
      }
    });
  }

  const taskRecorded = (task: Task) => ports.runs.some(run => run.id === task.id);
  const canRestart = (run: Run) => run.step === "cancelled" && !run.hidden && !ports.runs.some(other => other !== run && other.id === run.id && !ended(other));
  const findIdle = (test: (run: Run) => boolean) => stopped() ? undefined : ports.runs.find(run => !busy.has(run) && test(run));

  const canDispatch = (run: Run) => !busy.has(run) && !accepting.has(run) && !deciding.has(run) && !waiting.has(run.step) && !coolingDown(run) &&
    (!needsTurn(run) || workers.size < workerLimit) && (run.step !== "push" || (!pushing && !run.paused)) &&
    (run.step !== "approval" || currentBranch(run)?.status !== "green" || (!!run.approval && !run.paused));

  function wakeReplies() {
    if (stopped()) return;
    for (const run of [...ports.runs].sort((a, b) => a.since - b.since)) {
      if (run.answer && canDispatch(run)) void dispatch(run);
    }
  }

  function dispatch(run: Run, fresh = false) {
    const resume = resumingReply(run);
    const turn = needsTurn(run);
    const push = run.step === "push";
    const cancellation = new AbortController();
    dispatches.set(run, cancellation);
    if (turn) workers.add(run);
    if (push) pushing = true;
    return exclusive(run, async () => {
      try {
        if (fresh) await save();
        await act(run, cancellation.signal);
        // Hold the worker from reply acquisition through the resumed turn, not while the reply is queued.
        if (resume && run.step === "implement" && run.answer) await act(run, cancellation.signal);
        retryAfter.delete(run);
      } catch {
        // A transient error must not let this run repeatedly take the only worker or push slot.
        // Save failures stop the repository instead.
        if (!stopped() && run.step !== "cancelling") retryAfter.set(run, Date.now() + 30_000);
      } finally {
        dispatches.delete(run);
        if (turn) workers.delete(run);
        if (push) pushing = false;
      }
    }).then(() => {
      if (turn || run.answer) wakeReplies();
      return run.step === "done" ? archiveCompletedSession(run) : settleCancellation(run);
    });
  }

  return {
    async decide(id: string, revision: string) {
      const run = ports.runs.find(item => runId(item) === id && item.step === "approval" && item.reviewerOwns && item.reviewId === revision && !item.approval);
      if (stopped() || !run || deciding.has(run) || !run.candidate || !run.worktree || !currentBranch(run)) return false;
      const candidate = run.candidate;
      const current = () => !stopped() && run.step === "approval" && run.candidate === candidate && run.reviewId === revision;
      deciding.add(run);
      try {
        const task = await ports.tracker.lookup(run.id);
        if (!current()) return false;
        if (task.status !== rules.review || task.assigneeId !== rules.reviewer) {
          await move(run, "review", { issue: "review", reason: "The task changed in Kaneo. No publication was authorized." });
          return false;
        }
        const unchanged = await ports.candidateCurrent(run.worktree, candidate);
        if (!current()) return false;
        if (!unchanged) {
          await handoff(run, checkoutChanged);
          return false;
        }
        run.approval = { revision, ...candidate };
        await save();
        return true;
      } finally { deciding.delete(run); }
    },
    async pauseRun(id: string, paused: boolean) {
      const run = ports.runs.find(item => runId(item) === id);
      if (stopped() || !run || !canPause(run) || (run.step === "push" && busy.has(run))) return false;
      run.paused = paused;
      await save();
      return true;
    },
    async recheckCi(id: string) {
      const run = findIdle(item => runId(item) === id && !!canRecheckCi(item));
      if (!run) return false;
      return exclusive(run, async () => {
        if (run.ciRecovery === "branch") {
          const branch = currentBranch(run);
          if (!branch) return false;
          branch.started = Date.now();
          branch.status = "running";
          await move(run, "approval", { ciRecovery: undefined, issue: run.approval ? undefined : "approval", reason: undefined });
        } else {
          await move(run, "resume", { resumeTo: "ci", ciStarted: Date.now(), ciRecovery: undefined, reason: undefined });
        }
        return true;
      });
    },
    async retryChecks(id: string) {
      const run = findIdle(item => runId(item) === id && canRetryChecks(item));
      if (!run) return false;
      return exclusive(run, async () => {
        await move(run, "resume", { resumeTo: "check", pipelineBusySince: undefined, reason: undefined, reviewId: undefined });
        return true;
      });
    },
    async cancelRun(id: string) {
      const run = ports.runs.find(item => runId(item) === id);
      if (stopped() || !run || ended(run) || run.step === "cancelling") return false;
      const saved = move(run, "cancelling", { confirmPush: run.step === "push" && run.candidate ? true : undefined });
      dispatches.get(run)?.abort();
      await saved;
      if (!run.confirmPush) await settleCancellation(run);
      return true;
    },
    async removeRun(id: string) {
      const run = ports.runs.find(item => runId(item) === id);
      if (stopped() || !run || !ended(run) || run.hidden) return false;
      // Retain a dispatch record even when the user removes the visible history row.
      run.hidden = true;
      await save();
      return true;
    },
    async restartRun(id: string) {
      const run = ports.runs.find(item => runId(item) === id);
      if (stopped() || !run || !canRestart(run)) return false;
      const current = await ports.tracker.lookup(run.id);
      const eligible = current.status === rules.review ? [rules.reviewer, rules.factory].includes(current.assigneeId ?? "") :
        [rules.todo, rules.progress].includes(current.status) && current.assigneeId === rules.factory;
      if (!eligible || stopped() || !canRestart(run)) return false;
      ports.runs.push({ id: run.id, ticket: run.ticket, title: run.title, step: "claim", attemptId: randomUUID(), attempts: 0, since: Date.now() });
      await save();
      return true;
    },
    canReconfigure: () => !reloading && !busy.size && !settling.size && !accepting.size && !deciding.size && ports.runs.every(run => ended(run) || run.step === "review"),
    needsTick: () => !stopped() && ports.runs.some(run => canDispatch(run) || canArchive(run) ||
      (run.step === "cancelling" && !busy.has(run) && !settling.has(run))),
    wakeReplies,
    async tick() {
      if (stopped()) return;
      const operations = ports.runs.filter(run => run.step === "cancelling").map(settleCancellation);
      for (const run of [...ports.runs].sort((a, b) => a.since - b.since)) {
        if (canDispatch(run)) operations.push(dispatch(run));
        else if (canArchive(run)) operations.push(archiveCompletedSession(run));
      }
      await Promise.all(operations);
    },
    async reloadQueue() {
      if (stopped() || reloading) return false;
      reloading = true;
      try {
        queue = await ports.tracker.queue(rules.todo, rules.factory);
        if (stopped()) return false;
        // Keep capacity for existing ready and resuming runs. Leftovers need another reload.
        const pending = ports.runs.filter(run => !coolingDown(run) && !workers.has(run) && (run.step === "claim" ||
          needsTurn(run) || (run.step === "resume" && (run.resumeTo ?? "implement") === "implement"))).length;
        let open = workerLimit - workers.size - pending;
        const claims: Promise<void>[] = [];
        for (const task of queue) {
          if (open <= 0) break;
          if (taskRecorded(task)) continue;
          const run: Run = { ...task, step: "claim", since: Date.now(), attempts: 0 };
          ports.runs.push(run);
          claims.push(dispatch(run, true));
          open--;
        }
        await Promise.all(claims);
        return !stopped();
      } catch { return false; }
      finally { reloading = false; }
    },
    managesTurn(id: string) { return !stopped() && ports.runs.some(run => workers.has(run) && run.sessionId === id && run.inTurn && run.step === "implement"); },
    async report(id: string, report: Report) {
      const run = ports.runs.find(item => workers.has(item) && item.sessionId === id && item.inTurn && item.step === "implement");
      if (!run || run.report || stopped()) return false;
      run.report = report;
      await save();
      return true;
    },
    async answer(id: string, path: string | undefined, answer: string, record: (text: string) => void) {
      const run = ports.runs.find(item => !ended(item) && (item.sessionId === id || (path && item.sessionPath === path)) &&
        (awaitingReply(item) || acceptsSteering(item) || item.answer || (item.step === "cancelling" && acceptsReply(item.issue))));
      if (!run || !answer.trim()) return false;
      if (stopped()) throw new Error("Factory is unavailable and could not accept your reply.");
      if (run.step === "cancelling") throw new Error("The Factory run is being cancelled and cannot accept a reply.");
      if (run.answer || accepting.has(run)) throw new Error("A Factory reply is already queued for this run.");
      let recorded!: () => void;
      accepting.set(run, new Promise(resolve => { recorded = resolve; }));
      const originalStep = run.step;
      try {
        run.sessionId = id;
        if (acceptsSteering(run)) await move(run, run.reviewerOwns ? "resume" : "implement", {
          answer, candidate: undefined, reviewId: undefined, ciRecovery: undefined, resumeTo: undefined, reason: undefined,
          returnedFrom: run.ciRecovery === "main" ? "CI on main" : run.ciRecovery === "branch" ? "Branch CI" : "Approval",
        });
        else if (originalStep === "blocked") await move(run, "resume", { answer });
        else { run.answer = answer; await save(); }
        record(answer);
      } catch (error) {
        run.answer = undefined;
        if (run.step === "resume" && originalStep === "blocked") run.step = "blocked";
        if (!stopped()) await save();
        throw error;
      } finally { accepting.delete(run); recorded(); }
      return true;
    },
    board(): Board {
      const task = (run: Run) => ({ id: runId(run), ticket: run.ticket, title: run.title });
      const links = (run: Run) => ({
        ...(run.sessionId ? { sessionId: run.sessionId } : {}),
        ...(run.sessionPath ? { sessionPath: run.sessionPath } : {}),
        ...(run.ciUrl ? { ciUrl: run.ciUrl } : {}),
      });
      const evidence = (run: Run) => {
        const localChecks = run.failedCheck ?? (run.step !== "merge" && verified(run) ? run.localCheck?.summary : undefined);
        return {
          ...(run.approval ? { approved: true } : {}),
          ...(localChecks ? { localChecks } : {}),
        };
      };
      return {
        status: available ? "ready" : "unavailable", branch: rules.branch,
        queue: queue.filter(item => !taskRecorded(item)),
        active: ports.runs.filter(run => !ended(run)).map(run => ({
          ...task(run), phase: phaseFor(run), since: run.since,
          ...(run.step === "cancelling" ? { cancelling: true, ...(run.confirmPush ? { phase: "Push" as const, confirmingPush: true } : {}) } :
            run.answer && (run.step !== "implement" || run.inTurn) ? { replyQueued: true } :
            !run.answer && awaitingReply(run) ? { issue: run.issue === "paused" ? "paused" as const : "question" as const } :
            run.issue && run.issue !== "question" && (run.issue !== "approval" || run.step === "approval") ? { issue: run.issue } : {}),
          ...(run.step === "implement" && run.returnedFrom ? { returnedFrom: run.returnedFrom } : {}),
          ...links(run), ...evidence(run),
          ...(run.step === "check" && run.pipelineBusySince !== undefined ? { reason: "Waiting for the local pipeline to become available." } :
            !run.answer && (run.step === "review" || run.step === "resume" || run.step === "merge" || run.issue === "paused") && run.reason ? { reason: run.reason.split("\n")[0]?.slice(0, 800) } : {}),
          ...(canRetryChecks(run) ? { canRetryChecks: true } : {}),
          ...(canRecheckCi(run) ? { canRecheckCi: true } : {}),
          ...(canPause(run) && (run.step !== "push" || !busy.has(run)) ? { canPause: true } : {}),
          ...(run.paused ? { paused: true } : {}),
          ...(run.step === "approval" && run.reviewerOwns && run.reviewId && !run.approval && currentBranch(run) ? { approvalRevision: run.reviewId } : {}),
          ...(currentBranch(run) && (run.step === "approval" || run.step === "handoff" || run.ciRecovery === "branch") ? {
            featureBranch: run.branchCheck?.branch, branchCiStatus: run.branchCheck?.status, branchCiUrl: run.branchCheck?.url,
          } : {}),
        })),
        recent: ports.runs.filter(run => ended(run) && !run.hidden).sort((a, b) => b.since - a.since).map(run => ({
          ...task(run), ...links(run), ...evidence(run), since: run.since, outcome: run.step === "cancelled" ? "cancelled" : "done",
          ...(run.pushOutcome ? { pushOutcome: run.pushOutcome } : {}), ...(canRestart(run) ? { canRestart: true } : {}),
        })),
      };
    },
  };
}
