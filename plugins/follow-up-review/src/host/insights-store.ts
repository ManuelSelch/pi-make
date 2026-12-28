import { closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { trackingStore } from "./tracking.js";
import { DatabaseSync } from "node:sqlite";
import type { Finding, ModelIdentity, ReviewJob } from "../insights-contract.js";
import { suggestionSchema, type Feedback, type Suggestion } from "../analysis-contract.js";

type Verdict = Pick<Finding, "outcome" | "pattern">;
type SavedVerdict = Verdict & ModelIdentity;

function prepareFile(path: string) {
  if (!isAbsolute(path)) throw new Error("Review storage requires an absolute host path.");
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = lstatSync(dir);
  const uid = process.getuid?.();
  if (!info.isDirectory() || (info.mode & 0o077) !== 0 || (uid !== undefined && info.uid !== uid))
    throw new Error("Review storage requires a private host directory.");

  const fd = openSync(path, constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.nlink !== 1 || (uid !== undefined && file.uid !== uid))
      throw new Error("Review storage requires a private host file.");
    fchmodSync(fd, 0o600);
  } finally { closeSync(fd); }
}

export function openInsightsStore(path: string) {
  prepareFile(path);
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      PRAGMA journal_mode = DELETE;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS verdicts (
        episode_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
        provider TEXT NOT NULL, model TEXT NOT NULL, rubric TEXT NOT NULL,
        outcome TEXT NOT NULL, pattern TEXT,
        UNIQUE (episode_id, fingerprint, provider, model, rubric)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT NOT NULL UNIQUE, status TEXT NOT NULL, started INTEGER NOT NULL,
        total INTEGER NOT NULL, completed INTEGER NOT NULL, failed INTEGER NOT NULL
      ) STRICT;
      CREATE UNIQUE INDEX IF NOT EXISTS one_running_job ON jobs(status) WHERE status = 'running';
      CREATE TABLE IF NOT EXISTS improvement_feedback (
        project TEXT NOT NULL, signal TEXT NOT NULL, feedback TEXT NOT NULL CHECK (feedback IN ('kept', 'dismissed')),
        PRIMARY KEY (project, signal)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS repository_suggestions (
        project TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
        PRIMARY KEY (project, id)
      ) STRICT;
      -- The path belongs to one host. Opening it after restart never replays requests.
      UPDATE jobs SET status = 'interrupted' WHERE status = 'running';
    `);
    const latest = db.prepare(`SELECT provider, model, rubric, outcome, pattern FROM verdicts
      WHERE episode_id = ? AND fingerprint = ? ORDER BY rowid DESC LIMIT 1`);
    const matching = db.prepare(`SELECT 1 FROM verdicts
      WHERE episode_id = ? AND fingerprint = ? AND provider = ? AND model = ? AND rubric = ?`);
    const save = db.prepare(`INSERT INTO verdicts (episode_id, fingerprint, provider, model, rubric, outcome, pattern)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (episode_id, fingerprint, provider, model, rubric) DO NOTHING`);
    const latestJob = db.prepare("SELECT id, status, total, completed, failed FROM jobs ORDER BY rowid DESC LIMIT 1");
    const start = db.prepare("INSERT INTO jobs (id, status, started, total, completed, failed) VALUES (?, 'running', ?, ?, 0, 0)");
    const progress = db.prepare(`UPDATE jobs SET completed = completed + ?, failed = failed + ?,
      status = CASE WHEN completed + failed + 1 = total THEN 'complete' ELSE 'running' END
      WHERE id = ? AND status = 'running'`);
    const interrupt = db.prepare("UPDATE jobs SET status = 'interrupted' WHERE id = ? AND status = 'running'");
    const feedback = db.prepare("SELECT signal, feedback FROM improvement_feedback WHERE project = ?");
    const setFeedback = db.prepare(`INSERT INTO improvement_feedback (project, signal, feedback) VALUES (?, ?, ?)
      ON CONFLICT (project, signal) DO UPDATE SET feedback = excluded.feedback`);
    const clearFeedback = db.prepare("DELETE FROM improvement_feedback WHERE project = ? AND signal = ?");
    const listSuggestions = db.prepare("SELECT data FROM repository_suggestions WHERE project = ? ORDER BY rowid DESC");
    const saveSuggestion = db.prepare(`INSERT INTO repository_suggestions (project, id, data) VALUES (?, ?, ?)
      ON CONFLICT (project, id) DO UPDATE SET data = excluded.data WHERE data <> excluded.data`);
    return {
      tracking: trackingStore(db),
      suggestions: (project: string) => listSuggestions.all(project).map(row => suggestionSchema.parse(JSON.parse(row.data as string))),
      saveSuggestion(project: string, suggestion: Suggestion) {
        db.exec("BEGIN IMMEDIATE");
        try {
          if (saveSuggestion.run(project, suggestion.id, JSON.stringify(suggestion)).changes) clearFeedback.run(project, suggestion.id);
          db.exec("COMMIT");
        } catch (error) { db.exec("ROLLBACK"); throw error; }
      },
      feedback: (project: string) => new Map(feedback.all(project).map(row => [row.signal as string, row.feedback as Feedback])),
      setFeedback: (project: string, signal: string, value: Feedback | null) => {
        if (value) setFeedback.run(project, signal, value);
        else clearFeedback.run(project, signal);
      },
      latest: (id: string, fingerprint: string) => latest.get(id, fingerprint) as SavedVerdict | undefined,
      has: (id: string, fingerprint: string, model: ModelIdentity) =>
        matching.get(id, fingerprint, model.provider, model.model, model.rubric) !== undefined,
      job: () => (latestJob.get() as ReviewJob | undefined) ?? null,
      start: (id: string, total: number, now: number) => { start.run(id, now, total); },
      interrupt: (id: string) => { interrupt.run(id); },
      record(job: string, id: string, fingerprint: string, model: ModelIdentity, verdict: Verdict | null) {
        db.exec("BEGIN IMMEDIATE");
        try {
          if (progress.run(verdict ? 1 : 0, verdict ? 0 : 1, job).changes !== 1) throw new Error("Review job is not running.");
          if (verdict) save.run(id, fingerprint, model.provider, model.model, model.rubric, verdict.outcome, verdict.pattern);
          db.exec("COMMIT");
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
      close: () => db.close(),
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
