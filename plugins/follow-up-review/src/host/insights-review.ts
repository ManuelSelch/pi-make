import { createHash, randomUUID } from "node:crypto";
import { findingSchema, modelSchema, outcomeLabels, type Episode, type EvidenceRow, type Finding, type InsightsHandlers,
  type LocalOverview, type ModelIdentity, type PreparedEpisode, type ReviewJob, type ReviewOverview } from "../insights-contract.js";
import { openInsightsStore } from "./insights-store.js";

type Options = {
  dbPath: string;
  scan(project: string | null, refresh?: boolean): Promise<{ overview: LocalOverview; episodes: PreparedEpisode[] }>;
  provider: {
    describe(): Promise<ModelIdentity | null>;
    submit(model: ModelIdentity, evidence: readonly EvidenceRow[], signal: AbortSignal): Promise<Pick<Finding, "outcome" | "pattern">>;
  };
  clock?: () => number;
};
type Store = ReturnType<typeof openInsightsStore>;
type Candidate = { episode: Episode; evidence: EvidenceRow[]; fingerprint: string };
type Job = { id: string; abort: AbortController };
type Summary = Omit<ReviewOverview, "available" | "message" | "job">;
type ReviewHandlers = Omit<InsightsHandlers, "local" | "analysis" | "investigations" | "decide">;

const limit = 40;
const pageSize = 25;
const unavailable = "Episode review provider is unavailable.";
const storageError = "Session Insights storage is unavailable.";
const scanError = "Unable to scan local episodes.";
const closedError = "Session Insights review is closed.";
const busy = "An approved review is already running.";
const missingConsent = "That approval is no longer available. Preview a new batch.";
const ok = <T>(value: T) => ({ ok: true as const, value });
const fail = (message: string) => ({ ok: false as const, message });
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const newestFirst = (a: Episode, b: Episode) => compare(b.date, a.date) || compare(a.id, b.id);
const correction = (outcome: Finding["outcome"]) => outcome === "Missed requirement" || outcome === "Other correction";
const actionable = (outcome: Finding["outcome"]) => correction(outcome) || outcome === "New refinement";

function candidate({ evidence: rows, ...episode }: PreparedEpisode): Candidate {
  const evidence = rows.map(({ role, text }) => ({ role, text }));
  const fingerprint = createHash("sha256").update(JSON.stringify(evidence)).digest("hex");
  return { episode, evidence, fingerprint };
}

function priority({ evidence }: Candidate) {
  const reply = evidence.findLast(row => row.role === "user")?.text ?? "";
  if (/\b(?:wrong|broken|missing|forgot|failed|still|instead|redo|revert|doesn’t work|doesn't work|did not|didn't|should have)\b/i.test(reply)) return 0;
  if (/\b(?:thanks|thank you|looks good|works|approved|continue|great)\b/i.test(reply)) return 1;
  return 2;
}

function selectBatch(candidates: Candidate[], size: number) {
  // Spread the first pass across sessions, rather than spending a batch on one long revision loop.
  const seen = new Set<string>();
  const first: Candidate[] = [], remaining: Candidate[] = [];
  for (const entry of [...candidates].sort((a, b) => priority(a) - priority(b))) {
    const id = entry.episode.session.id;
    (seen.has(id) ? remaining : first).push(entry);
    seen.add(id);
  }
  const ranked = [0, 1, 2].map(rank => [...first, ...remaining].filter(entry => priority(entry) === rank));
  // Reserve space for ordinary and unclear replies: this is a targeted sample, not a population rate.
  const reserve = size >= 3 ? Math.max(1, Math.floor(size / 8)) : 0;
  const selected = [...ranked[0]!.slice(0, size - 2 * reserve), ...ranked[1]!.slice(0, reserve), ...ranked[2]!.slice(0, reserve)];
  const included = new Set(selected);
  return [...selected, ...ranked.flat().filter(entry => !included.has(entry))].slice(0, size);
}

function savedFindings(store: Store, candidates: Candidate[]): Finding[] {
  return candidates.flatMap(({ episode, fingerprint }) => {
    // Show the last saved verdict for these excerpts even if its model is no longer available.
    const saved = store.latest(episode.id, fingerprint);
    if (!saved) return [];
    const { provider, model, rubric, outcome, pattern } = saved;
    return [{ episode, outcome, pattern, model: { provider, model, rubric } }];
  });
}

type Label = Episode["project"];
function labels(values: Label[]) {
  return [...new Map(values.map(value => [value.id, value])).values()]
    .sort((a, b) => compare(a.label, b.label) || compare(a.id, b.id));
}

function summarize(saved: Finding[]) {
  const rows = new Map<string, ReviewOverview["outcomes"][number]>();
  const recurring = new Map<string, { count: number; worktrees: Set<string> }>();
  for (const { episode, outcome, pattern } of saved) {
    const { project, worktree } = episode;
    const row = rows.get(project.id) ?? { project, counts: outcomeLabels.map(() => 0) };
    const i = outcomeLabels.indexOf(outcome);
    row.counts[i] = (row.counts[i] ?? 0) + 1;
    rows.set(project.id, row);
    if (!correction(outcome) || !pattern) continue;
    const entry = recurring.get(pattern) ?? { count: 0, worktrees: new Set<string>() };
    entry.count++;
    entry.worktrees.add(JSON.stringify([project.id, worktree.id]));
    recurring.set(pattern, entry);
  }
  return {
    findings: saved.filter(entry => actionable(entry.outcome)).length,
    reviewed: saved.length,
    outcomes: labels([...rows.values()].map(row => row.project)).map(project => rows.get(project.id)!),
    patterns: [...recurring].filter(([, entry]) => entry.count >= 2)
      .map(([label, entry]) => ({ label, count: entry.count, worktrees: entry.worktrees.size }))
      .sort((a, b) => b.count - a.count || compare(a.label, b.label)),
  };
}

function safePattern(pattern: string | null, evidence: EvidenceRow[]) {
  // Persist short category labels only, not quotes, explanations or raw provider output.
  if (typeof pattern !== "string") return null;
  const label = pattern.trim();
  if (!label || label.length > 120 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label)) return null;
  const lower = label.toLowerCase();
  if (evidence.some(row => {
    const text = row.text.trim().toLowerCase();
    return text === lower || (text.length >= 12 && lower.includes(text));
  })) return null;
  return label;
}

export function createInsightsReview(options: Options): {
  tracking(): Store["tracking"];
  verdicts(episodes: PreparedEpisode[]): Finding[];
  close(): void; feedbackFor: Store["feedback"]; suggestions: Store["suggestions"]; saveSuggestion: Store["saveSuggestion"]; handlers: ReviewHandlers;
} {
  let closed = false;
  let store: Store | undefined;
  let active: Job | undefined;
  let preparing: symbol | undefined;
  const now = options.clock ?? Date.now;
  let pending: { id: string; model: ModelIdentity; entries: Candidate[]; expiresAt: number } | undefined;
  // If a later scan or read fails, keep the last content-free coverage for that scope.
  const coverage = new Map<string | null, Summary>();
  let lastJob: ReviewJob | null = null;

  function storage() { return store ??= openInsightsStore(options.dbPath); }

  function resetStorage() {
    const job = active;
    active = undefined;
    pending = undefined;
    preparing = undefined;
    if (job) {
      try { store?.interrupt(job.id); } catch { /* Reopening also marks interrupted jobs. */ }
      if (lastJob?.id === job.id && lastJob.status === "running") lastJob = { ...lastJob, status: "interrupted" };
      job.abort.abort();
    }
    try { store?.close(); } catch { /* Storage is already unavailable. */ }
    store = undefined;
  }

  async function candidates(project: string | null, refresh?: boolean) {
    const { overview, episodes } = await options.scan(project, refresh);
    const unique = new Map<string, PreparedEpisode>();
    for (const episode of episodes) {
      if (episode.date < overview.current.start || episode.date > overview.current.end) continue;
      if (project !== null && episode.project.id !== project) continue;
      if (!unique.has(episode.id)) unique.set(episode.id, episode);
    }
    return [...unique.values()].sort(newestFirst).map(candidate);
  }

  async function describe() {
    try {
      const model = modelSchema.safeParse(await options.provider.describe());
      return model.success ? model.data : null;
    } catch { return null; }
  }

  async function run(db: Store, job: Job, model: ModelIdentity, entries: Candidate[]) {
    for (const { episode, evidence, fingerprint } of entries) {
      if (active !== job) return;
      let verdict: Pick<Finding, "outcome" | "pattern"> | null = null;
      try {
        const result = await options.provider.submit({ ...model }, structuredClone(evidence), job.abort.signal);
        const outcome = findingSchema.shape.outcome.safeParse(result.outcome);
        if (outcome.success) verdict = { outcome: outcome.data, pattern: actionable(outcome.data) ? safePattern(result.pattern, evidence) : null };
      } catch { /* One provider failure does not invalidate other verdicts. */ }
      if (active !== job) return;
      try {
        db.record(job.id, episode.id, fingerprint, model, verdict);
        lastJob = db.job();
      } catch {
        resetStorage();
        return;
      }
    }
    active = undefined;
  }

  return {
    close() {
      closed = true;
      resetStorage();
      coverage.clear();
    },
    tracking() { return storage().tracking; },
    verdicts(episodes) { return savedFindings(storage(), episodes.map(candidate)); },
    feedbackFor(project) { return storage().feedback(project); },
    suggestions(project) { return storage().suggestions(project); },
    saveSuggestion(project, suggestion) { storage().saveSuggestion(project, suggestion); },
    handlers: {
      async feedback({ project, signal, value }) {
        if (closed) return fail(closedError);
        try { storage().setFeedback(project, signal, value); return ok(null); }
        catch { resetStorage(); return fail(storageError); }
      },
      async review({ project }) {
        if (closed) return fail(closedError);
        let entries: Candidate[] | undefined;
        let message: string | null = null;
        try { entries = await candidates(project); } catch { message = scanError; }
        const model = await describe();
        if (closed) return fail(closedError);
        let summary = coverage.get(project) ?? { eligible: entries?.length ?? 0, ...summarize([]) };
        try {
          const db = storage();
          lastJob = db.job();
          if (entries) {
            summary = { eligible: entries.length, ...summarize(savedFindings(db, entries)) };
            coverage.delete(project);
            coverage.set(project, summary);
            if (coverage.size > 32) coverage.delete(coverage.keys().next().value!);
          }
        } catch {
          resetStorage();
          message = storageError;
        }
        message ??= model ? null : unavailable;
        return ok(structuredClone({ ...summary, available: message === null, message, job: lastJob }));
      },
      async prepare({ project, limit: size = limit, episodes }) {
        if (closed) return fail(closedError);
        if (active) return fail(busy);
        pending = undefined;
        const token = Symbol();
        preparing = token;
        let entries: Candidate[];
        try { entries = await candidates(project, true); }
        catch {
          if (preparing === token) preparing = undefined;
          return fail(scanError);
        }
        const model = await describe();
        if (closed) return fail(closedError);
        if (preparing !== token || active) return fail(missingConsent);
        preparing = undefined;
        if (!model) return fail(unavailable);
        try {
          const db = storage();
          if (episodes) entries = entries.filter(entry => episodes.includes(entry.episode.id));
          const fresh = entries.filter(entry => !db.has(entry.episode.id, entry.fingerprint, model));
          const selected = selectBatch(fresh, size);
          const id = selected.length ? randomUUID() : null;
          if (id) pending = { id, model, entries: selected, expiresAt: now() + 5 * 60_000 };
          return ok({ id, reused: entries.length - fresh.length, model: { ...model },
            episodes: structuredClone(selected.map(({ episode, evidence }) => ({ ...episode, evidence }))) });
        } catch {
          resetStorage();
          return fail(storageError);
        }
      },
      async approve({ id }) {
        if (closed) return fail(closedError);
        if (active) return fail(busy);
        if (pending?.id !== id) return fail(missingConsent);
        const { model, entries, expiresAt } = pending;
        pending = undefined;
        if (now() >= expiresAt) return fail(missingConsent);
        const job = { id, abort: new AbortController() };
        const progress = { id, status: "running" as const, total: entries.length, completed: 0, failed: 0 };
        try {
          const db = storage();
          db.start(id, entries.length, Math.trunc(now()));
          active = job;
          lastJob = progress;
          void run(db, job, model, entries);
          return ok({ ...progress });
        } catch {
          resetStorage();
          return fail(storageError);
        }
      },
      async cancel({ id }) {
        if (closed) return fail(closedError);
        if (pending?.id !== id) return fail(missingConsent);
        pending = undefined;
        return ok(null);
      },
      async findings({ project, worktree, session, page }) {
        if (closed) return fail(closedError);
        if ((worktree !== null && project === null) || (session !== null && worktree === null))
          return fail("Select a project and worktree before narrowing findings to a session.");
        let entries: Candidate[];
        try { entries = await candidates(null); } catch { return fail(scanError); }
        if (closed) return fail(closedError);
        try {
          const findings = savedFindings(storage(), entries).filter(entry => actionable(entry.outcome));
          const inProject = project === null ? findings : findings.filter(entry => entry.episode.project.id === project);
          const inWorktree = worktree === null ? inProject : inProject.filter(entry => entry.episode.worktree.id === worktree);
          const filtered = session === null ? inWorktree : inWorktree.filter(entry => entry.episode.session.id === session);
          filtered.sort((a, b) => compare(a.episode.project.label, b.episode.project.label)
            || compare(a.episode.project.id, b.episode.project.id) || newestFirst(a.episode, b.episode));
          const offset = (page - 1) * pageSize;
          return ok({ items: filtered.slice(offset, offset + pageSize), count: filtered.length, pageSize, options: {
            projects: labels(findings.map(entry => entry.episode.project)),
            worktrees: project === null ? [] : labels(inProject.map(entry => entry.episode.worktree)),
            sessions: worktree === null ? [] : labels(inWorktree.map(entry => entry.episode.session)),
          } });
        } catch {
          resetStorage();
          return fail(storageError);
        }
      },
      async evidence({ id, project }) {
        if (closed) return fail(closedError);
        let entries: Candidate[];
        try { entries = await candidates(project ?? null, true); } catch { return fail(scanError); }
        if (closed) return fail(closedError);
        const entry = entries.find(item => item.episode.id === id);
        try {
          const cached = entry && storage().latest(id, entry.fingerprint);
          if (cached && actionable(cached.outcome)) return ok(entry.evidence);
          return fail("Matching reviewed evidence is no longer available.");
        } catch {
          resetStorage();
          return fail(storageError);
        }
      },
    },
  };
}
