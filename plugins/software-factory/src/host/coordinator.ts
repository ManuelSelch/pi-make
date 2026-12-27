import { randomUUID } from "node:crypto";
import type { Board, Review } from "../contract.js";
import { defaultWorkerLimit } from "./config.js";
import type { Report, Run } from "./state.js";

type Task = Board["queue"][number];
type Candidate = NonNullable<Run["candidate"]>;
type Phase = Board["active"][number]["phase"];
type Rules = { branch: string; target: string; todo: string; progress: string; review: string; done: string; factory: string; reviewer: string; retries: number; ciTimeoutMs: number; workerLimit?: number };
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
  prompt(id: string, message: string, hidden?: boolean): Promise<void>;
  replyNotice(run: Run, message: string): Promise<void>;
  prepareCiRepair?(path: string): Promise<void>;
  integrate(run: Run): Promise<{ kind: "conflict" } | { kind: "changed" } | { kind: "ready"; candidate: Candidate }>;
  check(path: string, candidate: Candidate, run: Run): Promise<{ ok: boolean; detail: string } | { kind: "busy" | "changed" | "moved" }>;
  inspect(path: string, candidate: Candidate): Promise<string | null>;
  push(path: string, candidate: Candidate): Promise<"accepted" | "moved">;
  ci(sha: string): Promise<{ outcome: "waiting" | "green" | "red" | "unavailable"; url?: string; detail?: string }>;
}
const visiblePhase: Partial<Record<Run["step"], Phase>> = {
  claim: "Queued", implement: "Implementing", merge: "Merge", check: "Local checks", approval: "Approval", push: "Push", ci: "CI on main", complete: "CI on main",
};
const checkUnavailable = "The approved Pi pipeline could not run. Check its setup and approval.";
const checkBusy = "The local pipeline is still busy. Retry local checks after the other run finishes.";
const checkoutChanged = "The worktree changed after the candidate was saved. Inspect it before retrying.";
const busyWaitMs = 5 * 60_000;

function canRetryChecks(run: Run) {
  // The earlier pre-push handoff (including PIC-33) already stores this exact reason.
  return run.step === "review" && run.reviewerOwns === true && !!run.candidate && !!run.worktree && !run.approval &&
    (run.reason === checkUnavailable || run.reason === checkBusy);
}

const kickoff = "Work on the assigned task in this worktree only. Do not push, modify the factory configuration, or use credentials. Make and test the patch. Call factory_report once at the end with ready, a question for the user, or a blocker. Use this tool instead of interactive confirmation or questionnaire tools. If you ask a question, stop after the tool call.";

export function createCoordinator(ports: Ports) {
  let queue: Task[] = [];
  let available = true;
  let polling = false;
  let storageFailed = false;
  // A registry has exactly one coordinator per GitHub target.
  let pushing = false;
  const workers = new Set<string>();
  const busy = new Set<string>();
  const retryAfter = new Map<string, number>();
  const accepting = new Map<string, Promise<void>>();
  const rules = ports.describe();
  const workerLimit = rules.workerLimit ?? defaultWorkerLimit;
  const coolingDown = (run: Run) => (retryAfter.get(run.id) ?? 0) > Date.now();
  const resumingReply = (run: Run) => run.step === "resume" && !!run.answer;
  const needsTurn = (run: Run) => (run.step === "implement" && !run.inTurn) || resumingReply(run);
  const waiting = new Set<Run["step"]>(["done", "review", "blocked", "approval"]);

  // Reserve synchronously before the first await. Reports are part of an already-reserved turn.
  async function exclusive<T>(run: Run, operation: () => Promise<T>) {
    busy.add(run.id);
    try { return await operation(); }
    finally { busy.delete(run.id); }
  }
  const stopped = () => storageFailed || ports.stopped?.() === true;
  async function save() {
    try { await ports.save(); }
    catch (error) { storageFailed = true; available = false; throw error; }
  }
  const move = async (run: Run, step: Run["step"], fields: Partial<Run> = {}) => {
    Object.assign(run, fields, { step, since: Date.now() });
    await save();
  };
  const handoff = (run: Run, reason: string, isQuestion = false) => move(run, "handoff", { reason, issue: isQuestion ? "question" : "review", inTurn: false });
  async function rejectReply(run: Run, reason: string, delivered = false) {
    await accepting.get(run.id);
    if (run.answer || delivered) await ports.replyNotice(run, `Factory could not resume with your reply: ${reason}`).catch(() => undefined);
    await move(run, "review", { issue: "review", reason, answer: undefined, inTurn: false });
  }
  const awaitingReply = (run: Run) => (run.inTurn && run.report?.kind === "question") ||
    (run.issue === "question" && (run.step === "handoff" || run.step === "blocked"));
  async function stillOwned(run: Run) {
    const task = await ports.tracker.lookup(run.id);
    if (task.status === rules.progress && task.assigneeId === rules.factory) return true;
    await rejectReply(run, "The task status or assignee changed in Kaneo. No further work was dispatched.");
    return false;
  }
  async function repair(run: Run, issue: "merge" | "local" | "ci", request: string) {
    if (run.attempts >= rules.retries) return handoff(run, `Repair limit reached. ${request}`);
    const returnedFrom = issue === "merge" ? "Merge" : issue === "local" ? "Local checks" : "CI on main";
    await move(run, "implement", { issue, returnedFrom, request, attempts: run.attempts + 1, turn: issue === "merge" ? "merge" : "implement", report: undefined, candidate: undefined, reviewId: undefined, approval: undefined });
  }
  async function act(run: Run) {
    if (stopped()) return;
    const tracker = ports.tracker;
    switch (run.step) {
      case "claim": {
        const task = await tracker.lookup(run.id);
        if (task.assigneeId !== rules.factory || ![rules.todo, rules.progress].includes(task.status)) {
          ports.runs.splice(ports.runs.indexOf(run), 1); await save(); return;
        }
        if (task.status === rules.todo && !stopped()) await tracker.move(run.id, rules.progress, rules.todo, rules.factory);
        return move(run, "implement");
      }
      case "handoff": {
        const task = await tracker.lookup(run.id);
        if (stopped()) return;
        if (task.status === rules.progress && task.assigneeId === rules.factory) {
          await tracker.move(run.id, rules.review, rules.progress, rules.factory);
        } else if (task.status !== rules.review) {
          return rejectReply(run, "The task changed before the handoff could be recorded.");
        }
        const current = await tracker.lookup(run.id);
        if (stopped()) return;
        if (current.status === rules.review && current.assigneeId === rules.factory) await tracker.assign(run.id, rules.reviewer, rules.review, rules.factory);
        else if (current.status !== rules.review || current.assigneeId !== rules.reviewer)
          return rejectReply(run, "The reviewer or status changed in Kaneo.");
        return move(run, run.issue === "question" ? run.answer ? "resume" : "blocked" : run.issue === "approval" ? "approval" : "review", { reviewerOwns: true });
      }
      case "resume": {
        const current = await tracker.lookup(run.id);
        if (stopped()) return;
        if (!run.reviewerOwns || ![rules.review, rules.progress].includes(current.status) || ![rules.reviewer, rules.factory].includes(current.assigneeId ?? ""))
          return rejectReply(run, "The task changed while awaiting review.");
        if (current.assigneeId === rules.reviewer) await tracker.assign(run.id, rules.factory, current.status, rules.reviewer);
        const verified = await tracker.lookup(run.id);
        if (stopped()) return;
        if (verified.assigneeId !== rules.factory || ![rules.review, rules.progress].includes(verified.status))
          return rejectReply(run, "The task changed while resuming.");
        if (verified.status === rules.review) await tracker.move(run.id, rules.progress, rules.review, rules.factory);
        return move(run, run.resumeTo ?? "implement", { resumeTo: undefined, reviewerOwns: false, reason: undefined, issue: !run.answer && run.turn === "merge" ? "merge" : undefined });
      }
      case "complete": {
        const task = await tracker.lookup(run.id);
        if (stopped()) return;
        if (task.status !== rules.done) {
          if (task.status !== rules.progress || task.assigneeId !== rules.factory) return stillOwned(run).then(() => undefined);
          await tracker.move(run.id, rules.done, rules.progress, rules.factory);
        }
        return move(run, "done");
      }
      case "blocked": case "approval": case "review": case "done": return;
    }
    if (!await stillOwned(run) || stopped()) return;
    switch (run.step) {
      case "implement": {
        if (run.inTurn) {
          if (run.report?.kind === "question") return handoff(run, "The Pi session has a question for you.", true);
          return handoff(run, "The server was interrupted during a Pi turn. Review the saved session before continuing.");
        }
        const answer = run.answer;
        try {
          const path = await ports.checkout(run);
          run.worktree = path;
          if (run.issue === "ci" && !answer) await ports.prepareCiRepair?.(path);
          const session = await ports.session(run);
          if (stopped()) return;
          const request = answer
            ? `Continue the current task in this session using the user's reply below. Chat feedback or mockup approval is not authorization to publish.\n\n${answer}`
            : run.request ?? `Kaneo task ${run.ticket}: ${run.title}\n\n${await tracker.description(run.id)}`;
          if (stopped()) return;
          Object.assign(run, session, { inTurn: true, report: undefined, answer: undefined });
          await save();
          if (stopped()) return;
          await ports.prompt(session.sessionId, `${kickoff}\n\n${request}`, ...(answer ? [true] as const : []));
        } catch {
          if (stopped()) return;
          const reason = "The Pi session or checkout could not complete its turn. Inspect the worktree and session.";
          if (answer || run.answer) return rejectReply(run, reason, !!answer);
          return handoff(run, reason);
        }
        if (stopped()) return;
        const report = run.report as Report | undefined;
        if (report?.kind === "question") return handoff(run, "The Pi session has a question for you.", true);
        if (report?.kind !== "ready") return handoff(run, report?.detail ?? "The Pi turn ended without a factory result.");
        return move(run, "merge", { inTurn: false, report: undefined, request: undefined });
      }
      case "merge": {
        let result: Awaited<ReturnType<Ports["integrate"]>>;
        try { result = await ports.integrate(run); }
        catch { if (!stopped()) await handoff(run, "Could not integrate the candidate with the configured target branch."); return; }
        if (stopped()) return;
        if (result.kind === "changed") return handoff(run, checkoutChanged);
        if (result.kind === "conflict") return repair(run, "merge", "Resolve the existing merge conflicts in the factory worktree and finish the merge without discarding main's changes. Then report ready for fresh checks.");
        return move(run, "check", { candidate: result.candidate, issue: undefined, turn: undefined, returnedFrom: undefined });
      }
      case "check": {
        if (!run.worktree || !run.candidate) return handoff(run, "The integrated candidate is missing.");
        let result: Awaited<ReturnType<Ports["check"]>>;
        try { result = await ports.check(run.worktree, run.candidate, run); }
        catch { if (!stopped()) await handoff(run, checkUnavailable); return; }
        if (stopped()) return;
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
        try { result = await ports.push(run.worktree, run.candidate); }
        catch (error) {
          if (Date.now() - run.since < rules.ciTimeoutMs) throw error;
          if (!stopped()) await handoff(run, "Could not confirm a fast-forward push to the target branch. Inspect the remote before retrying.");
          return;
        }
        if (stopped()) return;
        if (result === "moved") return move(run, "merge", { candidate: undefined, approval: undefined, reviewId: undefined });
        return move(run, "ci", { ciStarted: Date.now(), ciUrl: undefined });
      }
      case "ci": {
        if (!run.candidate) return handoff(run, "The pushed candidate is missing.");
        if (Date.now() - (run.ciStarted ?? Date.now()) >= rules.ciTimeoutMs) return handoff(run, "CI did not report a green result before the deadline.");
        const result = await ports.ci(run.candidate.sha);
        if (stopped()) return;
        if (result.url && run.ciUrl !== result.url) { run.ciUrl = result.url; await save(); }
        if (result.outcome === "green") return move(run, "complete");
        if (result.outcome === "unavailable") return handoff(run, "The configured CI run did not complete successfully.");
        if (result.outcome === "red") return repair(run, "ci", `CI on the published commit ${run.candidate.sha} failed. Fix it without discarding later changes from main. CI: ${result.url ?? "read the configured GitHub Actions run"}.\n\n${result.detail ?? ""}`);
      }
    }
  }
  const findIdle = (test: (run: Run) => boolean) => stopped() ? undefined : ports.runs.find(run => !busy.has(run.id) && test(run));

  async function inspectReview(run: Run, revision?: string): Promise<Review | null> {
    const { id, candidate, worktree, reviewId } = run;
    if (!candidate || !worktree || !reviewId || (revision && revision !== reviewId)) return null;
    const current = await ports.tracker.lookup(id);
    if (stopped()) return null;
    if (current.status !== rules.review || current.assigneeId !== rules.reviewer) {
      await move(run, "review", { issue: "review", reason: "The task changed in Kaneo. No push was authorized." });
      return null;
    }
    const patch = await ports.inspect(worktree, candidate);
    if (stopped()) return null;
    if (patch === null) {
      await move(run, "resume", { resumeTo: "merge", candidate: undefined, approval: undefined, reviewId: undefined,
        reason: "The candidate or main changed. The Factory will merge, recheck, and request approval again." });
      return null;
    }
    return patch.trim() ? { id, ticket: run.ticket, revision: reviewId, ...candidate, patch, target: rules.target } : null;
  }

  const canDispatch = (run: Run) => !busy.has(run.id) && !accepting.has(run.id) && !waiting.has(run.step) && !coolingDown(run) &&
    (!needsTurn(run) || workers.size < workerLimit) && (run.step !== "push" || !pushing);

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
    if (turn) workers.add(run.id);
    if (push) pushing = true;
    return exclusive(run, async () => {
      try {
        if (fresh) await save();
        await act(run);
        // Hold the worker from reply acquisition through the resumed turn, not while the reply is queued.
        if (resume && run.step === "implement" && run.answer) await act(run);
        retryAfter.delete(run.id);
      } catch {
        // A transient error must not let this run repeatedly take the only worker or push slot.
        // Save failures stop the repository instead.
        if (!stopped()) retryAfter.set(run.id, Date.now() + 30_000);
      } finally {
        if (turn) workers.delete(run.id);
        if (push) pushing = false;
      }
    }).then(() => { if (turn || run.answer) wakeReplies(); });
  }

  return {
    async review(id: string) {
      const run = findIdle(item => item.id === id && item.step === "approval");
      return run ? exclusive(run, () => inspectReview(run)) : null;
    },
    async decide(id: string, revision: string, feedback?: string) {
      const run = findIdle(item => item.id === id && item.step === "approval");
      if (!run) return false;
      return exclusive(run, async () => {
        const review = await inspectReview(run, revision);
        if (!review || stopped()) return false;
        const request = feedback ? `The reviewer requested changes before push:\n${feedback}` : undefined;
        await move(run, "resume", { resumeTo: feedback ? "implement" : "push", request, reason: undefined,
          approval: feedback ? undefined : { revision, sha: review.sha, base: review.base },
          ...(feedback ? { candidate: undefined, reviewId: undefined, returnedFrom: "Approval" } : {}) });
        return true;
      });
    },
    async retryChecks(id: string) {
      const run = findIdle(item => item.id === id && canRetryChecks(item));
      if (!run) return false;
      return exclusive(run, async () => {
        await move(run, "resume", { resumeTo: "check", pipelineBusySince: undefined, reason: undefined, reviewId: undefined });
        return true;
      });
    },
    canReconfigure: () => !polling && !busy.size && !accepting.size && ports.runs.every(run => run.step === "done" || run.step === "review"),
    wakeReplies,
    async tick() {
      if (stopped()) return;
      let refreshed = false;
      if (!polling) {
        polling = true;
        try {
          queue = await ports.tracker.queue(rules.todo, rules.factory);
          available = refreshed = true;
        } catch { available = false; }
        finally { polling = false; }
      }
      if (stopped()) { available = false; return; }
      const operations: Promise<void>[] = [];
      for (const run of [...ports.runs].sort((a, b) => a.since - b.since)) {
        if (canDispatch(run)) operations.push(dispatch(run));
      }
      if (refreshed) {
        // Leave unadmitted tasks on the tracker queue. Existing ready and resuming runs go first.
        const pending = ports.runs.filter(run => !coolingDown(run) && !workers.has(run.id) && (run.step === "claim" ||
          needsTurn(run) || (run.step === "resume" && (run.resumeTo ?? "implement") === "implement"))).length;
        let open = workerLimit - workers.size - pending;
        for (const task of queue) {
          if (open <= 0) break;
          if (ports.runs.some(run => run.id === task.id)) continue;
          const run: Run = { ...task, step: "claim", since: Date.now(), attempts: 0 };
          ports.runs.push(run);
          operations.push(dispatch(run, true));
          open--;
        }
      }
      await Promise.all(operations);
    },
    managesTurn(id: string) { return !stopped() && ports.runs.some(run => workers.has(run.id) && run.sessionId === id && run.inTurn && run.step === "implement"); },
    async report(id: string, report: Report) {
      const run = ports.runs.find(item => workers.has(item.id) && item.sessionId === id && item.inTurn && item.step === "implement");
      if (!run || run.report || stopped()) return false;
      run.report = report;
      await save();
      return true;
    },
    async answer(id: string, path: string | undefined, answer: string, record: (text: string) => void) {
      const run = ports.runs.find(item => (item.sessionId === id || (path && item.sessionPath === path)) && (awaitingReply(item) || item.answer));
      if (!run || !answer.trim()) return false;
      if (stopped()) throw new Error("Factory is unavailable and could not accept your reply.");
      if (run.answer || accepting.has(run.id)) throw new Error("A Factory reply is already queued for this question.");
      let recorded!: () => void;
      accepting.set(run.id, new Promise(resolve => { recorded = resolve; }));
      const blocked = run.step === "blocked";
      try {
        run.sessionId = id;
        if (blocked) await move(run, "resume", { answer });
        else { run.answer = answer; await save(); }
        record(answer);
      } catch (error) {
        run.answer = undefined;
        if (run.step === "resume" && run.issue === "question") run.step = "blocked";
        if (!stopped()) await save();
        throw error;
      } finally { accepting.delete(run.id); recorded(); }
      return true;
    },
    board(): Board {
      const task = (run: Run) => ({ id: run.id, ticket: run.ticket, title: run.title });
      return {
        status: available ? "ready" : "unavailable", branch: rules.branch,
        queue: queue.filter(item => !ports.runs.some(run => run.id === item.id)),
        active: ports.runs.filter(run => run.step !== "done").map(run => ({
          ...task(run), phase: run.answer ? "Implementing" : canRetryChecks(run) || run.resumeTo === "check" || run.reason === checkoutChanged ? "Local checks" : run.issue === "merge" ? "Merge" : visiblePhase[run.step] ?? (run.ciUrl ? "CI on main" : run.turn === "merge" ? "Merge" : "Implementing"), since: run.since,
          ...(run.answer && (run.step !== "implement" || run.inTurn) ? { replyQueued: true } : {}),
          ...(!run.answer && awaitingReply(run) ? { issue: "question" as const } : run.issue && run.issue !== "question" && (run.issue !== "approval" || run.step === "approval") ? { issue: run.issue } : {}), ...(run.sessionId ? { sessionId: run.sessionId } : {}),
          ...(run.step === "implement" && run.returnedFrom ? { returnedFrom: run.returnedFrom } : {}),
          ...(run.sessionPath ? { sessionPath: run.sessionPath } : {}), ...(run.ciUrl ? { ciUrl: run.ciUrl } : {}),
          ...(run.step === "check" && run.pipelineBusySince !== undefined ? { reason: "Waiting for the local pipeline to become available." } :
            !run.answer && (run.step === "review" || run.step === "resume" || run.step === "merge") && run.reason ? { reason: run.reason.split("\n")[0]?.slice(0, 800) } : {}),
          ...(canRetryChecks(run) ? { canRetryChecks: true } : {}),
        })),
        recent: ports.runs.filter(run => run.step === "done").slice(-5).reverse().map(run => ({
          ...task(run), since: run.since, ...(run.ciUrl ? { ciUrl: run.ciUrl } : {}),
        })),
      };
    },
  };
}
