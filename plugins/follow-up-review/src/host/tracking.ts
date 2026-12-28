import type { DatabaseSync } from "node:sqlite";
import { investigationSchema, type Decision, type Investigation, type InvestigationDraft, type Measurement, type Tracked } from "../tracking-contract.js";
import type { Attempt, Trace } from "./insights-traces.js";
import type { AnalysisObservation } from "./insights-analysis.js";

type Window = { start: string; end: string; observations: AnalysisObservation[]; traces: Trace[]; attempts: Attempt[] };
const nextDay = (date: string) => new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
function automatic(project: string, operation: string, data: Window, start: string): Measurement {
  const calls = data.attempts.filter(row => row.project === project && row.operation === operation && row.date >= start && row.date <= data.end);
  return { start, end: data.end, failures: calls.filter(row => row.failed).length, events: calls.length };
}

export function propose(project: string, input: InvestigationDraft, data: Window, minimum: number, today: string): Investigation {
  const sources = [...data.observations, ...data.traces].filter(row => row.project.id === project && row.date >= data.start && row.date <= data.end);
  const evidence = input.evidence.map(id => {
    const sourceId = id.startsWith("trace:episode:") ? id.slice(6) : id;
    const row = sources.find(item => item.id === sourceId);
    if (!row || ("assistant" in row && !row.assistant && !sources.some(parent => parent.id === row.parentEpisode && parent.session.id === row.session.id && "assistant" in parent && parent.assistant)))
      throw new Error("Use current follow-up or trace IDs from this repository.");
    return { id: row.id, date: row.date, session: row.session.id, worktree: row.worktree.label };
  });
  if (new Set(evidence.map(row => row.id)).size !== evidence.length || new Set(evidence.map(row => row.session)).size < minimum)
    throw new Error(`Use distinct evidence from at least ${minimum} sessions.`);
  const { metric } = input;
  const baseline = "operation" in metric ? automatic(project, metric.operation, data, data.start)
    : { start: data.start, end: data.end, events: metric.events, failures: metric.failures };
  if (!baseline.events || baseline.failures > baseline.events || baseline.failures * 100 <= input.targetPercent * baseline.events)
    throw new Error("Supply a valid baseline and a lower target failure rate.");
  return { ...input, project: sources[0]!.project, evidence, baseline, stage: "Proposed", history: [{ date: today, stage: "Proposed" }] };
}

export function measure(item: Investigation, data: Window): Measurement | null {
  if (!item.implemented) return null;
  if (item.stage === "Evaluated") return item.history.at(-1)?.snapshot ?? null;
  if ("manual" in item.metric) return item.history.findLast(event => event.snapshot)?.snapshot ?? null;
  const start = [data.start, nextDay(item.implemented)].sort()[1]!;
  return start > data.end ? null : automatic(item.project.id, item.metric.operation, data, start);
}

export function present(item: Investigation, data: Window): Tracked {
  const evidence = item.evidence.map(ref => {
    const matches = (row: AnalysisObservation | Trace) => row.id === ref.id && row.project.id === item.project.id && row.session.id === ref.session;
    const excerpt = data.observations.find(matches)?.reply ?? data.traces.find(matches)?.detail;
    return { ...ref, ...(excerpt && { excerpt }) };
  });
  return { ...item, evidence, after: measure(item, data) };
}

export function transition(item: Investigation, input: Decision, data: Window, today: string): Investigation {
  if (item.history.length !== input.revision || item.project.id !== input.project || item.id !== input.id) throw new Error("Stale investigation.");
  const { action, note } = input;
  const event: Investigation["history"][number] = { date: today, stage: item.stage };
  if (item.stage === "Proposed" && action === "accept") event.stage = "Accepted";
  else if (item.stage === "Proposed" && action === "dismiss") event.stage = "Dismissed";
  else if ((item.stage === "Accepted" && action === "undo") || (item.stage === "Dismissed" && action === "reopen")) event.stage = "Proposed";
  else if (item.stage === "Accepted" && action === "implement" && note) {
    event.stage = "Tracking";
    event.note = note;
  } else if (item.stage === "Evaluated" && action === "reopen") event.stage = "Tracking";
  else if (item.stage === "Tracking" && action === "evaluate" && note && input.outcome && item.implemented) {
    const manual = "manual" in item.metric;
    if (input.observed && !manual) throw new Error("Automatic metrics cannot be overridden.");
    const snapshot = manual ? input.observed && { ...input.observed, start: item.implemented, end: today } : measure(item, data);
    if (snapshot && snapshot.failures > snapshot.events) throw new Error("Invalid counts.");
    if (input.outcome !== "Insufficient evidence") {
      if (!snapshot || snapshot.events < item.minimum) throw new Error("Insufficient evidence.");
      if (input.outcome === "Effective" && snapshot.failures * 100 > item.targetPercent * snapshot.events) throw new Error("Target not met.");
      event.stage = "Evaluated";
    }
    event.note = note;
    event.outcome = input.outcome;
    if (snapshot) event.snapshot = snapshot;
  } else throw new Error("Invalid investigation transition.");
  return { ...item, stage: event.stage, ...(action === "implement" && { implemented: today }), history: [...item.history, event] };
}

export function trackingStore(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS investigations (project TEXT NOT NULL, id TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(project,id))`);
  const list = db.prepare("SELECT data FROM investigations WHERE ? IS NULL OR project = ? ORDER BY rowid DESC");
  const insert = db.prepare("INSERT OR IGNORE INTO investigations VALUES (?, ?, 1, ?)");
  const update = db.prepare("UPDATE investigations SET data = ?, revision = revision + 1 WHERE project = ? AND id = ? AND revision = ?");
  return {
    list: (project: string | null) => list.all(project, project).map(row => investigationSchema.parse(JSON.parse(row.data as string))),
    save(item: Investigation, expected: number) {
      const json = JSON.stringify(investigationSchema.parse(item));
      if (item.history.length !== expected + 1) throw new Error("Invalid revision.");
      const result = expected ? update.run(json, item.project.id, item.id, expected) : insert.run(item.project.id, item.id, json);
      if (!result.changes) throw new Error("Investigation already exists or was changed. Refresh first.");
    },
  };
}
