import { createHash } from "node:crypto";
import type { Improvement } from "../analysis-contract.js";
import type { Finding } from "../insights-contract.js";
import { excerpt, inspectTurn, type AnalysisObservation, type Policy } from "./insights-analysis.js";
import type { Attempt, Comparison, Trace } from "./insights-traces.js";

export type Verdict = Pick<Finding, "outcome" | "pattern"> & { id: string };
export interface EngineInput {
  observations: AnalysisObservation[]; traces: Trace[]; attempts: Attempt[]; findings: Verdict[];
  policy: (project: string) => Policy; scope: string | null; end: string;
}
export const sharedScope = { id: "insights:shared", label: "Across projects" };
type Card = { project: AnalysisObservation["project"]; item: Improvement };
const distinct = (rows: { session: { id: string } }[]) => new Set(rows.map(row => row.session.id)).size;
const fingerprint = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const group = <T>(rows: T[], key: (row: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = key(row);
    const values = groups.get(id) ?? [];
    values.push(row);
    groups.set(id, values);
  }
  return groups;
};

// A rule may propose a narrow, falsifiable intervention for an observed failure, never a diagnosis from a user keyword.
const interventions = {
  "pipeline-json": ["Stop parsing the pipeline status display as JSON", "Codemode called only pipeline_status and tried JSON.parse. The script failed on a control character before returning its result.", "Use the status tool directly or consume its structured result. Test with a multiline job log; the status must remain readable without parsing the display text."],
  "ambiguous-edit": ["Make ambiguous edits recoverable without another file scan", "The edit tool refused a replacement because its anchor matched multiple locations.", "Return the matching line numbers and a short context window on rejection. Retry with a unique anchor, never by replacing every match."],
  "missing-edit": ["Recover when the requested edit text is missing", "The requested old text was not present when the edit ran. This does not establish who changed the file.", "On mismatch, reread only the target block before retrying. Measure repeated failures on the same file before changing the edit tool."],
  "pipeline-busy": ["Join a running check instead of starting another", "Pipeline requests were rejected as busy. These are scheduling failures, not failing tests.", "On busy, check the active job and wait for its result. Reuse it only for the same checkout, revision and suites; otherwise queue one fresh check."],
  "pipeline-unconfigured": ["Skip attempts to run an unconfigured pipeline", "The pipeline tool reported no configuration. No tests started in those calls.", "Check configuration once per checkout. When absent, use the repository’s documented test command and report the pipeline as unavailable."],
  "browser-expression": ["Send browser_run an expression, not a function body", "Page evaluation rejected a top-level return or await before the browser check could run.", "Use a single expression or an invoked async function. Add a tool example that reads a title and awaits a page condition without a syntax retry."],
  "office-converter": ["Check the Office converter before parsing documents", "Document parsing stopped because LibreOffice was unavailable.", "Check whether the parser process can locate LibreOffice. If not, configure the converter once or use a PDF export; verify one representative document before retrying the batch."],
  "worker-timeout": ["Measure Codemode worker saturation", "Codemode could not acquire a worker within the wait limit. No script started on those attempts.", "Log queue depth and worker occupancy at timeout, without command content. If long waits dominate, move them to direct calls and compare acquisition failures before raising concurrency."],
  "screenshot-path": ["Choose an allowed destination before saving a screenshot", "The screenshot tool rejected the destination path, not the page.", "For requested screenshots, omit the path to use the tool default, or use a project-relative path instead of a guessed temporary directory."],
  "model-limit": ["Collect interrupted sessions in a resume queue", "A model usage-limit notice was followed by a manual continue message, not a request for a change.", "Group rate-limited sessions by reset time. Offer one reviewable resume action for unchanged tasks after reset, without replaying approvals or switching providers automatically."],
} as const;

function examples(rows: Trace[]) {
  const chosen = new Map<string, Trace>();
  const projects = group(rows, row => row.project.id);
  for (const bucket of projects.values()) chosen.set(bucket[0]!.session.id, bucket[0]!);
  for (const row of rows) if (!chosen.has(row.session.id)) chosen.set(row.session.id, row);
  return [...chosen.values()].slice(0, 5).map(({ id, date, session, worktree, source, project, tool, detail }) => ({
    id, session, worktree, source, request: "", assistant: "", reply: `${date} / ${project.label} / ${tool}: ${detail}`,
  }));
}

function compareAttempts(attempts: Attempt[], code: Trace["code"]) {
  const pairs: Partial<Record<Trace["code"], [Comparison, Comparison, string, string]>> = {
    "pipeline-json": ["pipeline-json", "pipeline-direct", "Codemode status scripts using JSON.parse", "direct pipeline_status calls"],
    "browser-expression": ["browser-body", "browser-expression", "browser_run calls starting with return or await", "other browser_run calls"],
    "ambiguous-edit": ["edit-short", "edit-long", "multi-edits with an anchor under 40 characters", "multi-edits with only longer anchors"],
  };
  const pair = pairs[code];
  if (!pair) return;
  const [lhs, rhs, label, comparison] = pair;
  const left = attempts.filter(row => row.operation === lhs), right = attempts.filter(row => row.operation === rhs);
  const sessions = new Set(left.map(row => row.session));
  const paired = new Set(right.filter(row => sessions.has(row.session)).map(row => row.session));
  const a = left.filter(row => paired.has(row.session)), b = right.filter(row => paired.has(row.session));
  const failures = (rows: Attempt[]) => rows.filter(row => row.failed).length;
  if (paired.size < 3 || a.length < 5 || b.length < 5 || failures(a) / a.length <= failures(b) / b.length) return;
  return { gap: failures(a) / a.length - failures(b) / b.length, text: `In ${paired.size} sessions using both: ${failures(a)}/${a.length} ${label} failed vs ${failures(b)}/${b.length} ${comparison}. All error types counted; not a controlled experiment.` };
}

function measuredCards(input: EngineInput): Card[] {
  const recent = Date.parse(input.end) - 13 * 86400000;
  const rows = [...new Map(input.traces.filter(row => row.failed).map(row => [row.id, row])).values()];
  for (const row of input.observations) {
    if (!/^you['’]ve hit your (?:session|usage) limit\b/i.test(row.assistant) || !/^\s*continue[.!]?\s*$/i.test(row.reply)) continue;
    rows.push({ ...row, id: `trace:${row.id}`, tool: "assistant", code: "model-limit", failed: true, detail: "Usage limit followed by a manual continue" });
  }
  const cards: (Card & { gap: number; merge: boolean })[] = [];
  const groups = group(rows, row => row.code === "merge" ? JSON.stringify([row.project.id, row.detail]) : row.code);
  for (const [key, events] of groups) {
    events.sort((a, b) => b.date.localeCompare(a.date));
    const first = events[0]!;
    const sessions = distinct(events), days = new Set(events.map(row => row.date)).size;
    const repos = group(events, row => row.project.id);
    const worktrees = new Set(events.map(row => row.worktree.id)).size;
    if (sessions < Math.max(3, ...[...repos.keys()].map(id => input.policy(id).minimumSessions)) || days < 2 || Date.parse(first.date) < recent) continue;
    const project = repos.size > 1 ? sharedScope : first.project;
    const breakdown = [...repos.values()].sort((a, b) => b.length - a.length).slice(0, 4).map(rows => `${rows[0]!.project.label}: ${distinct(rows)}`).join(", ");
    const comparison = compareAttempts(input.attempts, first.code);
    const merge = first.code === "merge";
    if (merge && (worktrees < 3 || /(?:^|\/)(?:package-lock\.json|Cargo\.lock|yarn\.lock)$/.test(first.detail))) continue;
    const [title, agent, next] = first.code === "merge" ? [
      `Check for conflicts in ${first.detail}`,
      `Git reported a content conflict in this file in ${worktrees} worktrees. Multiple conflict lines from one session do not count as separate sessions.`,
      /\.(?:md|mdx)$/.test(first.detail)
        ? "Compare the conflicting sections. If independent tasks append to one shared document, give each topic a separate linked file or collect changes at integration. Track new conflicts on this path."
        : "For branches still editing this path, run git merge-tree --write-tree HEAD <target> before integration. If the file has since been split or generated, dismiss this history. Do not auto-resolve conflicts.",
    ] : interventions[first.code];
    cards.push({ project, gap: comparison?.gap ?? 0, merge, item: {
      id: `suggestion:auto-${fingerprint(key)}`, kind: "Automation", title, agent, next, sessions, episodes: events.length, feedback: null,
      user: comparison?.text ?? `${events.length} recorded events across ${sessions} sessions on ${days} days. Most recent: ${first.date}.`,
      checked: `${repos.size} ${repos.size === 1 ? "project" : "projects"}, ${worktrees} worktrees. Sessions by project: ${breakdown}${repos.size > 4 ? ", …" : ""}. ${events.at(-1)!.date} to ${first.date}. ${events.filter(row => Date.parse(row.date) >= recent).length} events in the last 14 days. ${merge ? "Git conflict lines, not merge-tree forecasts." : "Historical evidence, not a check of the current configuration."}`,
      evidence: examples(events),
    } });
  }
  // Avoid flooding a busy repository with many files from the same few merges.
  const paths = new Map<string, number>();
  return cards.sort((a, b) => b.gap - a.gap || b.item.sessions - a.item.sessions || a.item.id.localeCompare(b.item.id)).filter(card => {
    if (!card.merge) return true;
    const n = paths.get(card.project.id) ?? 0;
    paths.set(card.project.id, n + 1);
    return n < 2;
  }).map(({ project, item }) => ({ project, item }));
}

const stop = new Set("the this that there here also just could should would about please what when will which want like dont have with from into then now does need make them more these some only and for can all not but how are you why did still was has its our use yes approved implement change fix check work agent again looks good after before those instead same other than where where server above below application".split(" "));
function terms(reply: string) {
  const text = reply.toLowerCase().replace(/\[image:[^\]]*\]/g, " ").split(/\s+/).filter(word => !/[\\/@`]/.test(word)).join(" ");
  const words = text.match(/[\p{L}][\p{L}-]{2,30}/gu)?.filter(w => !stop.has(w)).slice(0, 24) ?? [];
  return [...new Set(words.slice(1).flatMap((w, index) => w === words[index] ? [] : [`${words[index]} ${w}`]))];
}

const checkFailure = /^\s*(?:(?:the|local|github|project)\s+)*(?:pipeline|ci|e2e)\s+(?:is\s+)?(?:still\s+)?(?:failed|failing|red)\b/i;

function scopeDisagreements(input: EngineInput, saved: Map<string, Verdict>): Card[] {
  const rows = input.observations.filter(row => saved.get(row.id)?.pattern === "Unsupported completion claim" &&
    checkFailure.test(row.reply) && !inspectTurn(row, input.policy(row.project.id)).includes("verification-scope"))
    .sort((a, b) => b.date.localeCompare(a.date));
  const projects = new Set(rows.map(row => row.project.id));
  const sessions = distinct(rows);
  if (!rows.length || sessions < Math.max(3, ...[...projects].map(id => input.policy(id).minimumSessions)) ||
      new Set(rows.map(row => row.date)).size < 2 || Date.parse(rows[0]!.date) < Date.parse(input.end) - 13 * 86400000) return [];
  return [{ project: projects.size > 1 ? sharedScope : rows[0]!.project, item: {
    id: "suggestion:auto-verification-disagreement", kind: "Classifier", title: "Check Jev’s completion verdict against the actual test scope",
    user: "A later reply reports a failing check. That alone does not contradict a focused or earlier successful run.",
    agent: "Jev labeled these episodes “Unsupported completion claim”. The local rule found no explicit contradiction about the same named pipeline.",
    next: "Verify suite, revision and run in the cited exchanges. Use confirmed focused-pass/full-fail cases as negative examples alongside a genuine same-run contradiction when evaluating the rubric.",
    checked: "Disagreements, not proven misclassifications. Saved verdicts have not been changed.",
    sessions, episodes: rows.length, evidence: [...new Map(rows.map(row => [row.session.id, row])).values()].slice(0, 5).map(excerpt), feedback: null,
  } }];
}

function discover(input: EngineInput, saved: Map<string, Verdict>) {
  const clusters = new Map<string, AnalysisObservation[]>();
  const parents = new Map(input.observations.map(row => [row.id, row]));
  for (const row of input.observations) {
    const parent = row.parentEpisode && parents.get(row.parentEpisode);
    const consecutive = parent && parent.assistant && parent.session.id === row.session.id && parent.project.id === row.project.id;
    if ((!row.assistant && !consecutive) || /^\s*(?:Work on the assigned task|Please address these (?:diff|file) review comments|# Project Memory)/i.test(row.reply)) continue;
    const annotation = [...row.reply.matchAll(/^\*\*Feedback:\*\*\s*(.+)$/gim)].map(match => match[1]).join(" ");
    const reply = annotation || row.reply;
    const verdict = saved.get(row.id);
    const labels = row.assistant ? inspectTurn(row, input.policy(row.project.id)) : [];
    // Do not feed ordinary post-handoff failures back as evidence of false completion.
    if (checkFailure.test(reply) && !labels.includes("verification-scope")) continue;
    const correction = verdict && ["Other correction", "Missed requirement"].includes(verdict.outcome);
    if (!correction && !labels.length && !annotation && !/\b(?:wrong|broken|again|missing|still|instead|remove|revert|doesn.?t|didn.?t|not work|not update|merge ?conflicts?|keep failing|too many|forgot|why did|fix|do not need|don[’']?t need)\b/i.test(reply)) continue;
    const keys = [...terms(reply), ...labels.filter(id => id !== "mixed-approval").map(id => `signal:${id}`)];
    if (correction && verdict.pattern) keys.push(`jev:${verdict.pattern}`);
    for (const key of keys) {
      const hits = clusters.get(key) ?? [];
      hits.push(row);
      clusters.set(key, hits);
    }
  }
  const used = new Set<string>();
  const ranked = [...clusters].map(([topic, rows]) => {
    const sessions = distinct(rows);
    const reviewed = rows.filter(row => saved.has(row.id)).length;
    const corrections = rows.filter(row => ["Missed requirement", "Other correction"].includes(saved.get(row.id)?.outcome ?? "")).length;
    const score = sessions + 2 * corrections;
    return { topic, sessions, reviewed, corrections, score, rows };
  }).filter(item => item.sessions >= 2).sort((a, b) => b.score - a.score || a.topic.localeCompare(b.topic));
  return ranked.flatMap(({ rows, ...item }) => {
    const key = [...new Set(rows.map(row => row.session.id))].sort().join(":");
    if (used.has(key)) return [];
    used.add(key);
    const examples = [...new Map(rows.map(row => [row.session.id, row])).values()].sort((a, b) => Number(saved.has(b.id)) - Number(saved.has(a.id)) || b.date.localeCompare(a.date));
    const unreviewed = examples.find(row => !saved.has(row.id));
    if (unreviewed && examples.indexOf(unreviewed) >= 4) examples[3] = unreviewed;
    return [{ ...item, projects: new Set(rows.map(row => row.project.id)).size, worktrees: new Set(rows.map(row => row.worktree.id)).size,
      examples: examples.slice(0, 4).map(row => ({ ...excerpt(row), date: row.date, project: row.project.label, matched: row.matched, jev: saved.get(row.id) ?? null })) }];
  });
}

export function buildEngine(input: EngineInput) {
  const inScope = (row: AnalysisObservation | Trace) => input.scope === null || row.project.id === input.scope;
  const observations = input.observations.filter(inScope), traces = input.traces.filter(inScope);
  const scoped = { ...input, observations, traces, attempts: input.attempts.filter(row => input.scope === null || input.scope === row.project) };
  const saved = new Map(input.findings.map(row => [row.id, row]));
  const rows = [...observations, ...traces];
  const coverage = { projects: new Set(rows.map(row => row.project.id)).size, worktrees: new Set(rows.map(row => row.worktree.id)).size,
    sessions: distinct(rows), prompts: observations.length, followUps: observations.filter(row => row.assistant).length,
    reviewed: observations.filter(row => saved.has(row.id)).length, diagnostics: traces.length };
  return { coverage, cards: [...measuredCards(scoped), ...scopeDisagreements(scoped, saved)], leads: discover(scoped, saved) };
}
