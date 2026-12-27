import { randomUUID } from "node:crypto";
import type { Board, Review } from "../contract.js";
import type { Report, Run } from "./state.js";

type Task = Board["queue"][number];
type Candidate = NonNullable<Run["candidate"]>;
type Phase = Board["active"][number]["phase"];
type Rules = { branch: string; target: string; todo: string; progress: string; review: string; done: string; factory: string; reviewer: string; retries: number; ciTimeoutMs: number };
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
  prompt(id: string, message: string, signal: AbortSignal): Promise<void>;
  prepareCiRepair?(path: string): Promise<void>;
  integrate(run: Run): Promise<{ kind: "conflict" } | { kind: "changed" } | { kind: "ready"; candidate: Candidate }>;
  check(path: string, candidate: Candidate, run: Run, signal?: AbortSignal): Promise<{ ok: boolean; detail: string } | { kind: "busy" | "changed" | "moved" }>;
  inspect(path: string, candidate: Candidate): Promise<string | null>;
  push(path: string, candidate: Candidate, signal?: AbortSignal): Promise<"accepted" | "moved">;
  published(sha: string): Promise<boolean>;
  ci(sha: string, signal?: AbortSignal): Promise<{ outcome: "waiting" | "green" | "red" | "unavailable"; url?: string; detail?: string }>;
}
const visiblePhase: Partial<Record<Run["step"], Phase>> = {
  claim: "Queued", implement: "Implementing", merge: "Merge", check: "Local checks", approval: "Approval", push: "Push", ci: "CI on main", complete: "CI on main",
};
const runId = (run: Run) => run.attemptId ?? run.id;
const ended = (run: Run) => run.step === "done" || run.step === "cancelled";
const checkUnavailable = "The approved Pi pipeline could not run. Check its setup and approval.";
const checkBusy = "The local pipeline is still busy. Retry local checks after the other run finishes.";
const checkoutChanged = "The worktree changed after the candidate was saved. Inspect it before retrying.";
const busyWaitMs = 5 * 60_000;

function canRetryChecks(run: Run) {
  // The earlier pre-push handoff (including PIC-33) already stores this exact reason.
  return run.step === "review" && run.reviewerOwns && !!run.candidate && !!run.worktree && !run.approval &&
    (run.reason === checkUnavailable || run.reason === checkBusy);
}

const kickoff = "Work on the assigned task in this worktree only. Do not push, modify the factory configuration, or use credentials. Make and test the patch. Call factory_report once at the end with ready, a question for the user, or a blocker. Use this tool instead of interactive confirmation or questionnaire tools. If you ask a question, stop after the tool call.";

export function createCoordinator(ports: Ports) {
  let queue: Task[] = [];
  let available = true;
  let ticking = false;
  let storageFailed = false;
  const reviewing = new Set<string>();
  const settling = new Set<Run>();
  let working: { run: Run; cancellation: AbortController } | undefined;
  const rules = ports.describe();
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
  const handoff = (run: Run, reason: string, isQuestion = false) => move(run, "handoff", { reason, issue: isQuestion ? "question" : "review", inTurn: false });
  async function stillOwned(run: Run) {
    const task = await ports.tracker.lookup(run.id);
    if (task.status === rules.progress && task.assigneeId === rules.factory) return true;
    await move(run, "review", { issue: "review", reason: "The task status or assignee changed in Kaneo. No further work was dispatched." });
    return false;
  }
  async function repair(run: Run, issue: "merge" | "local" | "ci", request: string) {
    if (run.attempts >= rules.retries) return handoff(run, `Repair limit reached. ${request}`);
    const returnedFrom = issue === "merge" ? "Merge" : issue === "local" ? "Local checks" : "CI on main";
    await move(run, "implement", { issue, returnedFrom, request, attempts: run.attempts + 1, turn: issue === "merge" ? "merge" : "implement", report: undefined, candidate: undefined, reviewId: undefined, approval: undefined });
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
          return move(run, "review", { issue: "review", reason: "The task changed before the handoff could be recorded." });
        }
        const current = await tracker.lookup(run.id);
        if (interrupted()) return;
        if (current.status === rules.review && current.assigneeId === rules.factory) await tracker.assign(run.id, rules.reviewer, rules.review, rules.factory);
        else if (current.status !== rules.review || current.assigneeId !== rules.reviewer)
          return move(run, "review", { issue: "review", reason: "The reviewer or status changed in Kaneo." });
        return move(run, run.issue === "question" ? "blocked" : run.issue === "approval" ? "approval" : "review", { reviewerOwns: true });
      }
      case "resume": {
        const current = await tracker.lookup(run.id);
        if (interrupted()) return;
        if (!run.reviewerOwns || ![rules.review, rules.progress].includes(current.status) || ![rules.reviewer, rules.factory].includes(current.assigneeId ?? ""))
          return move(run, "review", { issue: "review", reason: "The task changed while awaiting review." });
        if (current.assigneeId === rules.reviewer) await tracker.assign(run.id, rules.factory, current.status, rules.reviewer);
        const verified = await tracker.lookup(run.id);
        if (interrupted()) return;
        if (verified.assigneeId !== rules.factory || ![rules.review, rules.progress].includes(verified.status))
          return move(run, "review", { issue: "review", reason: "The task changed while resuming." });
        if (verified.status === rules.review) await tracker.move(run.id, rules.progress, rules.review, rules.factory);
        const next = run.resumeTo ?? "implement";
        const request = run.request ?? (run.answer ? `Resume after the user's answer:\n${run.answer}` : undefined);
        return move(run, next, { request, answer: undefined, resumeTo: undefined, reviewerOwns: false, issue: run.turn === "merge" ? "merge" : undefined });
      }
      case "complete": {
        const task = await tracker.lookup(run.id);
        if (interrupted()) return;
        if (task.status !== rules.done) {
          if (task.status !== rules.progress || task.assigneeId !== rules.factory) return stillOwned(run).then(() => undefined);
          await tracker.move(run.id, rules.done, rules.progress, rules.factory);
        }
        return move(run, "done");
      }
      case "blocked": case "approval": case "review": case "done": case "cancelling": case "cancelled": return;
    }
    if (!await stillOwned(run) || interrupted()) return;
    switch (run.step) {
      case "implement": {
        if (run.inTurn) return handoff(run, "The server was interrupted during a Pi turn. Review the saved session before continuing.");
        try {
          const path = await ports.checkout(run);
          run.worktree = path;
          if (interrupted()) return;
          if (run.issue === "ci") await ports.prepareCiRepair?.(path);
          if (interrupted()) return;
          const session = await ports.session(run);
          Object.assign(run, session);
          if (interrupted()) return;
          const request = run.request ?? `Kaneo task ${run.ticket}: ${run.title}\n\n${await tracker.description(run.id)}`;
          if (interrupted()) return;
          Object.assign(run, { inTurn: true, report: undefined });
          await save();
          if (interrupted()) return;
          await ports.prompt(session.sessionId, `${kickoff}\n\n${request}`, signal);
        } catch { if (!interrupted()) await handoff(run, "The Pi session or checkout could not complete its turn. Inspect the worktree and session."); return; }
        if (interrupted()) return;
        const report = run.report as Report | undefined;
        if (report?.kind === "question") return handoff(run, "The Pi session has a question for you.", true);
        if (report?.kind !== "ready") return handoff(run, report?.detail ?? "The Pi turn ended without a factory result.");
        return move(run, "merge", { inTurn: false, report: undefined, request: undefined });
      }
      case "merge": {
        let result: Awaited<ReturnType<Ports["integrate"]>>;
        try { result = await ports.integrate(run); }
        catch { if (!interrupted()) await handoff(run, "Could not integrate the candidate with the configured target branch."); return; }
        if (interrupted()) return;
        if (result.kind === "changed") return handoff(run, checkoutChanged);
        if (result.kind === "conflict") return repair(run, "merge", "Resolve the existing merge conflicts in the factory worktree and finish the merge without discarding main's changes. Then report ready for fresh checks.");
        return move(run, "check", { candidate: result.candidate, issue: undefined, turn: undefined, returnedFrom: undefined });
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
          return handoff(run, checkoutChanged);
        }
        if (!result.ok) return repair(run, "local", `Local checks failed before push. Fix the issue and report ready.\n\n${result.detail}`);
        return move(run, "handoff", { issue: "approval", reviewId: randomUUID(), approval: undefined });
      }
      case "push": {
        if (!run.worktree || !run.candidate || !run.approval || run.approval.revision !== run.reviewId ||
          run.approval.sha !== run.candidate.sha || run.approval.base !== run.candidate.base)
          return handoff(run, "No approval matches the checked candidate. Nothing further was pushed.");
        let result: Awaited<ReturnType<Ports["push"]>>;
        try { result = await ports.push(run.worktree, run.candidate, signal); }
        catch (error) {
          if (interrupted()) return;
          if (Date.now() - run.since < rules.ciTimeoutMs) throw error;
          if (!interrupted()) await handoff(run, "Could not confirm a fast-forward push to the target branch. Inspect the remote before retrying.");
          return;
        }
        if (interrupted()) return;
        if (result === "moved") return move(run, "merge", { candidate: undefined, approval: undefined, reviewId: undefined });
        return move(run, "ci", { ciStarted: Date.now(), ciUrl: undefined });
      }
      case "ci": {
        if (!run.candidate) return handoff(run, "The pushed candidate is missing.");
        if (Date.now() - (run.ciStarted ?? Date.now()) >= rules.ciTimeoutMs) return handoff(run, "CI did not report a green result before the deadline.");
        const result = await ports.ci(run.candidate.sha, signal);
        if (interrupted()) return;
        if (result.url && run.ciUrl !== result.url) { run.ciUrl = result.url; await save(); }
        if (result.outcome === "green") return move(run, "complete");
        if (result.outcome === "unavailable") return handoff(run, "The configured CI run did not complete successfully.");
        if (result.outcome === "red") return repair(run, "ci", `CI on the published commit ${run.candidate.sha} failed. Fix it without discarding later changes from main. CI: ${result.url ?? "read the configured GitHub Actions run"}.\n\n${result.detail ?? ""}`);
      }
    }
  }
  async function reviewCandidate(id: string, revision?: string): Promise<Review | null> {
    const run = ports.runs.find(item => runId(item) === id && item.step === "approval");
    if (stopped() || !run?.candidate || !run.worktree || !run.reviewId || reviewing.has(id) || (revision && revision !== run.reviewId)) return null;
    const candidate = run.candidate;
    const expected = run.reviewId;
    reviewing.add(id);
    try {
      const current = await ports.tracker.lookup(run.id);
      if (stopped() || run.step !== "approval") return null;
      if (current.status !== rules.review || current.assigneeId !== rules.reviewer) {
        await move(run, "review", { issue: "review", reason: "The task changed in Kaneo. No push was authorized." });
        return null;
      }
      const patch = await ports.inspect(run.worktree, candidate);
      if (stopped() || run.step !== "approval" || run.reviewId !== expected) return null;
      if (patch === null) {
        await move(run, "resume", { resumeTo: "merge", candidate: undefined, approval: undefined, reviewId: undefined,
          reason: "The candidate or main changed. The Factory will merge, recheck, and request approval again." });
        return null;
      }
      if (!patch.trim()) return null;
      return { id, ticket: run.ticket, revision: expected, ...candidate, patch, target: rules.target };
    } finally { reviewing.delete(id); }
  }
  async function decide(id: string, revision: string, feedback?: string) {
    const review = await reviewCandidate(id, revision);
    const run = ports.runs.find(item => runId(item) === id && item.step === "approval" && item.reviewId === revision);
    if (!review || !run || stopped()) return false;
    const request = feedback ? `The reviewer requested changes before push:\n${feedback}` : undefined;
    await move(run, "resume", { resumeTo: feedback ? "implement" : "push", request, reason: undefined,
      approval: feedback ? undefined : { revision, sha: review.sha, base: review.base },
      ...(feedback ? { candidate: undefined, reviewId: undefined, returnedFrom: "Approval" } : {}) });
    return true;
  }
  async function settleCancellation(run: Run) {
    if (stopped() || run.step !== "cancelling" || working?.run === run || settling.has(run)) return;
    if (run.confirmPush && [...settling].some(other => other.confirmPush)) return;
    settling.add(run);
    try {
      const pushOutcome = run.ciStarted === undefined ? undefined : "published";
      if (run.confirmPush && run.candidate) {
        const published = await ports.published(run.candidate.sha).catch(() => undefined);
        if (published === undefined || stopped()) return; // Stay pending and retry without holding the worker.
        await move(run, "cancelled", { pushOutcome: published ? "published" : "not-published", confirmPush: undefined, inTurn: false });
        return;
      }
      await move(run, "cancelled", { pushOutcome, inTurn: false });
    } catch { /* save() makes a failed repository store unavailable. */ }
    finally { settling.delete(run); }
  }
  async function work(run: Run) {
    const cancellation = new AbortController();
    working = { run, cancellation };
    try { await act(run, cancellation.signal); }
    finally { working = undefined; }
  }
  const taskRecorded = (task: Task) => ports.runs.some(run => run.id === task.id);
  const canRestart = (run: Run) => run.step === "cancelled" && !run.hidden && !ports.runs.some(other => other !== run && other.id === run.id && !ended(other));
  return {
    review: reviewCandidate,
    decide,
    async retryChecks(id: string) {
      const run = ports.runs.find(item => runId(item) === id);
      if (stopped() || !run || !canRetryChecks(run)) return false;
      await move(run, "resume", { resumeTo: "check", pipelineBusySince: undefined, reason: undefined, reviewId: undefined });
      return true;
    },
    async cancelRun(id: string) {
      const run = ports.runs.find(item => runId(item) === id);
      if (stopped() || !run || ended(run) || run.step === "cancelling") return false;
      const saved = move(run, "cancelling", { confirmPush: run.step === "push" && run.candidate ? true : undefined });
      if (working?.run === run) working.cancellation.abort();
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
    canReconfigure: () => !ticking && !reviewing.size && !settling.size && ports.runs.every(run => ended(run) || run.step === "review"),
    async tick() {
      if (ticking || stopped()) return;
      ticking = true;
      const pending = Promise.all(ports.runs.map(run => settleCancellation(run)));
      let dispatched: Run | undefined;
      try {
        queue = await ports.tracker.queue(rules.todo, rules.factory);
        if (stopped()) return;
        available = true;
        const current = ports.runs.find(run => !ended(run) && !["cancelling", "review", "blocked", "approval", "resume"].includes(run.step)) ?? ports.runs.find(run => run.step === "resume");
        if (current) { dispatched = current; await work(current); return; }
        const next = queue.find(item => !taskRecorded(item));
        if (next) {
          const run: Run = { ...next, step: "claim", since: Date.now(), attempts: 0 };
          ports.runs.push(run);
          try { await save(); }
          catch (error) { ports.runs.pop(); throw error; }
          dispatched = run;
          if (!ended(run) && run.step !== "cancelling") await work(run);
        }
      } catch { if (dispatched?.step !== "cancelling") available = false; }
      finally {
        ticking = false;
        if (dispatched) await settleCancellation(dispatched);
        await pending;
      }
    },
    managesTurn(id: string) { return !stopped() && ports.runs.some(run => run.sessionId === id && run.inTurn && run.step === "implement"); },
    async report(id: string, report: Report) {
      const run = ports.runs.find(item => item.sessionId === id && item.inTurn && item.step === "implement");
      if (!run || run.report || stopped()) return false;
      run.report = report;
      await save();
      return true;
    },
    async answer(id: string, answer: string) {
      const run = ports.runs.find(item => item.sessionId === id && item.step === "blocked" && item.issue === "question");
      if (!run || !answer.trim() || stopped()) return false;
      await move(run, "resume", { answer });
      return true;
    },
    async bindBlockedSession(path: string, id: string) {
      const run = ports.runs.find(item => item.sessionPath === path && item.step === "blocked");
      if (run && run.sessionId !== id && !stopped()) { run.sessionId = id; await save(); }
    },
    board(): Board {
      const task = (run: Run) => ({ id: runId(run), ticket: run.ticket, title: run.title });
      const links = (run: Run) => ({
        ...(run.sessionId ? { sessionId: run.sessionId } : {}),
        ...(run.sessionPath ? { sessionPath: run.sessionPath } : {}),
        ...(run.ciUrl ? { ciUrl: run.ciUrl } : {}),
      });
      return {
        status: available ? "ready" : "unavailable", branch: rules.branch,
        queue: queue.filter(item => !taskRecorded(item)),
        active: ports.runs.filter(run => !ended(run)).map(run => ({
          ...task(run), phase: canRetryChecks(run) || run.resumeTo === "check" || run.reason === checkoutChanged ? "Local checks" : run.issue === "merge" ? "Merge" : visiblePhase[run.step] ?? (run.ciUrl ? "CI on main" : run.turn === "merge" ? "Merge" : "Implementing"), since: run.since,
          ...(run.step === "cancelling" ? { cancelling: true, ...(run.confirmPush ? { phase: "Push" as const, confirmingPush: true } : {}) } :
            run.issue && (run.issue !== "approval" || run.step === "approval") ? { issue: run.issue } : {}),
          ...(run.step === "implement" && run.returnedFrom ? { returnedFrom: run.returnedFrom } : {}),
          ...links(run),
          ...(run.step === "check" && run.pipelineBusySince !== undefined ? { reason: "Waiting for the local pipeline to become available." } :
            (run.step === "review" || run.step === "resume" || run.step === "merge") && run.reason ? { reason: run.reason.split("\n")[0]?.slice(0, 800) } : {}),
          ...(canRetryChecks(run) ? { canRetryChecks: true } : {}),
        })),
        recent: ports.runs.filter(run => ended(run) && !run.hidden).sort((a, b) => b.since - a.since).map(run => ({
          ...task(run), ...links(run), since: run.since, outcome: run.step === "cancelled" ? "cancelled" : "done",
          ...(run.pushOutcome ? { pushOutcome: run.pushOutcome } : {}), ...(canRestart(run) ? { canRestart: true } : {}),
        })),
      };
    },
  };
}
