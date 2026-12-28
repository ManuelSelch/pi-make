import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { policyFileSchema, signalIds, type Improvement, type PolicyOverrides, type RepositoryAnalysis, type Signal } from "../analysis-contract.js";

type ProjectRow = RepositoryAnalysis["projects"][number];
type Label = ProjectRow["project"];
type Decision = "approved" | "revision" | "question" | "other";
interface TurnText { request: string; assistant: string; reply: string }
export interface Proposal { id: string; kind: string; decision: Decision; revised: boolean; discussed?: boolean }
export interface AnalysisObservation extends TurnText {
  id: string; project: Label; worktree: Label; session: Label; date: string; source: string; matched: boolean; proposal?: Proposal;
}
export interface Policy { minimumSessions: number; phrases: Partial<Record<Signal, string[]>> }
export const defaultPolicy: Policy = { minimumSessions: 2, phrases: {} };
export const applyPolicy = (base: Policy, changes?: PolicyOverrides): Policy => ({
  minimumSessions: changes?.minimumSessions ?? base.minimumSessions, phrases: { ...base.phrases, ...changes?.phrases },
});
export async function readPolicy(agentDir: string) {
  try { return policyFileSchema.parse(JSON.parse(await readFile(join(agentDir, "pi-chat", "session-insights-policy.json"), "utf8"))); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1 as const, defaults: undefined, projects: undefined };
    throw new Error("Invalid Session Insights policy. Check session-insights-policy.json.");
  }
}

const plain = (s: string) => s.normalize("NFKC").replace(/[’‘]/g, "'").replace(/\*\*/g, "");
const accepted = /^\s*(?:yes\b|(?:mockup\s+)?approved\b|looks (?:really )?good\b|(?:that |this |it )works\b|go ahead\b|proceed\b|clean approved\b|i approve\b|ja\b|freigegeben\b)/i;
const editVerb = /\b(?:add|change|remove|replace|move|hide|show|reduce|increase|rename|fix|redo|make|use|keep|shorten|vereinfachen|entfern\w*)\b/i;
const revision = /\b(?:don'?t like|do not like|don'?t need|do not need|not yet|still (?:broken|missing)|too much|too many|looks (?:ugly|wrong)|not aligned|should not|needs? to)\b/i;
export const isFactorySetup = (text: string) => /^\s*Work on the assigned task in this worktree only\./i.test(text);
const explicitApproval = (text: string) => /^\s*(?:(?:mockup\s+)?approved\b|i approve\b|freigegeben\b)/i.test(text);
const variant = /\b(?:use|choose|take|pick) (?:variant|option|concept)\s+[\w-]+(?: [\w-]+){0,3}[.!]?\s*$/i;

export function reviewDecision(input: string, presented = true): Decision {
  const reply = plain(input);
  if (isFactorySetup(reply)) return "other";
  if (revision.test(reply) || (/\b(?:but|however|except)\b/i.test(reply) && editVerb.test(reply))) return "revision";
  if (accepted.test(reply)) {
    if (!presented && !explicitApproval(reply)) return "other";
    const remainder = reply.replace(accepted, "").replace(/^[\s.!,:;-]+/, "");
    if (editVerb.test(remainder) && !variant.test(remainder) && !/^implement\b/i.test(remainder) && !/^merge it[.!]?$/i.test(remainder)) return "revision";
    if (!explicitApproval(reply) && /\?/.test(remainder)) return "question";
    return "approved";
  }
  if (variant.test(reply) || /^(?:(?:please|now)\s+)?implement(?: it| this| the (?:mockup|plan))?[.!]?\s*$/i.test(reply.trim())) return "approved";
  if (/^(?:\s*[-*]?\s*)(?:(?:could|can|would) (?:you|we) |please |also |maybe )?(?:add|change|remove|replace|move|hide|show|reduce|increase|rename|fix|redo|make|shorten)\b/i.test(reply) || /\b(?:what|how) about\b/i.test(reply) && editVerb.test(reply)) return "revision";
  return /\?|^\s*(?:why|how|what|when|where|which)\b/i.test(reply) ? "question" : "other";
}

export function proposalKind(request: string, lastAssistant: string) {
  const response = plain(lastAssistant);
  if (/\b(?:recorded (?:your )?approval|mockup preview stopped|approved files preserved)\b/i.test(response)) return undefined;
  const explicitReview = /\b(?:approve|review|try)\s+(?:the |this |my |the updated |the revised )?(?:[\w-]+ ){0,3}(?:mockup|prototype)\b|\b(?:mockup|prototype)\s+(?:is )?(?:ready|for review)/i.test(response);
  const reviewLink = /https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/[^\s)\]]*(?:[?&](?:page|variant|concept)=|mockup)[^\s)\]]*/i.test(response);
  const reviewLanguage = /\b(?:approv\w*|review|try|preview|pick|feedback)\b/i.test(response);
  if (!explicitReview && !(reviewLink && reviewLanguage)) return undefined;
  if (/\b(?:approved mockup|approved prototype)\b/i.test(response) && !reviewLink && !/\b(?:approve|review)\s+(?:the |this )?(?:updated|new|revised)\b/i.test(response)) return undefined;
  // Use requested feature nouns, then the handoff if the user reply was short (e.g. "remove the title").
  const feature = (s: string) => {
    if (/\b(?:keyboard|shortcut|quick (?:open|switcher))\b/i.test(s)) return "Keyboard and navigation";
    if (/\b(?:dialog|menu|popup|popover|button|toolbar|copy|label|badge|icon)\b/i.test(s)) return "UI controls and dialogs";
    if (/\b(?:theme|colou?r|contrast|spacing|typography|padding)\b/i.test(s)) return "Visual polish";
    if (/\b(?:home(?:screen)?|inbox|dashboard|workflow|layout|view|panel|page|tab)\b/i.test(s)) return "Layouts and workflows";
  };
  return feature(request) ?? feature(response) ?? "Other mockups";
}

const definition: Record<Signal, Pick<Improvement, "kind" | "title" | "user" | "agent" | "next">> = {
  "verification-scope": { kind: "Automation", title: "Report the project pipeline separately from focused checks", user: "Reported a pipeline failure after a handoff.", agent: "Reported passing checks without an explicit status for the pipeline mentioned next. This is a scope gap, not proof the reported checks failed.", next: "Use the actual project pipeline result for a separate Passed, Failed, or Not run line. Keep focused checks and CI separate." },
  "compact-ui": { kind: "Prompt", title: "Set a compact UI default before iterating", user: "Asked to remove or shorten secondary UI text.", agent: "A draft or handoff included details that you then asked to hide, shorten, or move.", next: "Try: ‘Show the primary action and state. Move secondary details to the existing detail view; keep consequential warnings.’" },
  "mixed-approval": { kind: "Classifier", title: "Separate approval from the next instruction", user: "Approved something and also asked for a next step.", agent: "A single-label reply classifier can hide one of those two intents.", next: "Keep the decision and follow-up action separate. Never grant approval from a text classification." },
  "tool-cost": { kind: "Automation", title: "Investigate repeated high-effort runs", user: "Reported too much time, tool usage, or repeated testing.", agent: "Delivered a result, but the reply questioned how much effort it took, not whether the work was done.", next: "Compare tool calls and repeated checks for similar tasks before proposing a shorter verification path; keep required checks intact." },
};

const normalize = (s: string) => plain(s).toLowerCase().replace(/\s+/g, " ");
export function inspectTurn({ assistant, reply }: TurnText, policy: Policy): Signal[] {
  // Agentation includes selectors and component names; only its feedback is a user instruction.
  const annotations = Array.from(reply.matchAll(/^\*\*Feedback:\*\*\s*(.+)$/gim), match => match[1]!);
  const response = normalize(assistant), followUp = normalize(annotations.length ? annotations.join(". ") : reply);
  if (!response.trim() || isFactorySetup(reply)) return [];
  const found = new Set<Signal>();
  const local = /\blocal pipeline\b/.test(followUp);
  const remote = /\b(?:github (?:actions|ci)|ci)\b/.test(followUp);
  const failureReport = /^\s*(?:(?:but|however|the|our|my)\s+)*(?:(?:the )?local |github |project |pi )?(?:pipeline|ci|e2e|end-to-end tests?)\b.{0,35}\b(?:failed|failing|red|broken|didn't pass)\b|^\s*(?:i|we) (?:see|got|get)\b.{0,35}\b(?:pipeline|ci|e2e) (?:failure|error)\b/.test(followUp);
  const namesFailure = failureReport && !/\b(?:older|previous|last pushed|\d+\s*(?:h|hours?|days?) ago)\b/.test(followUp);
  const scopedInHandoff = local ? /\b(?:local|pi) pipeline\b/.test(response) : remote ? /\b(?:github (?:ci|actions)|ci)\b/.test(response) : /\b(?:pipeline|ci|e2e)\b/.test(response);
  if (namesFailure && /\b(?:pass(?:ed|ing)|succeed(?:ed)?|green)\b/.test(response) && !scopedInHandoff) found.add("verification-scope");
  if (/\b(?:remove|hide|shorten|omit|too much|don't need|do not need|no need|unnecessary|move|not be displayed)\b/.test(followUp) &&
      /\b(?:text|copy|hints?|labels?|descriptions?|notice|title|placeholder|tooltip|question)\b/.test(followUp) &&
      /\b(?:mockup|preview|dialog|tooltip|quick open|keyboard|banner|badge|label|notice|blocked state|popup|button|title)\b/.test(response)) found.add("compact-ui");
  const following = followUp.replace(accepted, "");
  if (accepted.test(followUp) && /(?:[.!;,]\s*|\b(?:now|then|also|and)\s+)(?:\s*(?:now|then|also|next|please|together)\b\s*)*(?:add|change|remove|replace|move|hide|show|reduce|increase|rename|fix|redo|make|use|keep|shorten|stop)\b/.test(following.trim())) found.add("mixed-approval");
  if (/\b(?:too many tool calls|too many tests|took (?:way |far )?too long|too many (?:reruns|retries)|why (?:so many|did (?:you|it) (?:rerun|take)))\b/.test(followUp)) found.add("tool-cost");
  const words = (value: string) => value.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const haystack = ` ${words(followUp)} `;
  for (const id of signalIds) {
    if (policy.phrases[id]?.some(phrase => {
      const needle = words(normalize(phrase));
      return needle.length >= 4 && haystack.includes(` ${needle} `);
    })) found.add(id);
  }
  return signalIds.filter(id => found.has(id));
}

export function summarizeAnalysis(observations: AnalysisObservation[], policy: Policy | ((project: string) => Policy)): Pick<RepositoryAnalysis, "projects"> {
  const excerpt = ({ id, source, session, worktree, request, assistant, reply }: AnalysisObservation) => ({ id, source, session, worktree, request, assistant, reply });
  type Example = ProjectRow["approvals"][number]["examples"][number];
  type Cycle = { kind: string; revision: boolean; question: boolean; final?: Decision; examples: Map<Decision, Example> };
  const groups = new Map<string, { project: Label; signals: Map<Signal, AnalysisObservation[]>; cycles: Map<string, Cycle> }>();
  for (const item of observations) {
    const id = item.project.id;
    const group = groups.get(id) ?? { project: item.project, signals: new Map(), cycles: new Map() };
    groups.set(id, group);
    for (const signal of inspectTurn(item, typeof policy === "function" ? policy(id) : policy)) {
      const rows = group.signals.get(signal) ?? [];
      rows.push(item);
      group.signals.set(signal, rows);
    }
    const trace = item.proposal;
    if (!trace) continue;
    const cycle: Cycle = group.cycles.get(trace.id) ?? { kind: trace.kind, revision: false, question: false, examples: new Map() };
    if (cycle.final === "approved") continue;
    cycle.revision ||= trace.revised || trace.decision === "revision";
    cycle.question ||= !!trace.discussed || trace.decision === "question";
    cycle.final = trace.decision;
    cycle.examples.set(trace.decision, { ...excerpt(item), decision: trace.decision });
    group.cycles.set(trace.id, cycle);
  }
  const projects = Array.from(groups.values(), g => {
    const improvements = Array.from(g.signals, ([id, rows]): Improvement => {
      const distinct = new Map(rows.map(row => [row.session.id, row]));
      return { id, ...definition[id], sessions: distinct.size, episodes: rows.length, feedback: null,
        evidence: Array.from(distinct.values()).reverse().slice(0, 5).map(excerpt) };
    }).filter(row => row.sessions >= (typeof policy === "function" ? policy(g.project.id) : policy).minimumSessions)
      .sort((a, b) => b.sessions - a.sessions || a.id.localeCompare(b.id));
    const approvals = new Map<string, ProjectRow["approvals"][number]>();
    for (const cycle of g.cycles.values()) {
      const row = approvals.get(cycle.kind) ?? { feature: cycle.kind, direct: 0, afterDiscussion: 0, revisedAndApproved: 0, revisedNotApproved: 0, open: 0, observed: 0, examples: [] };
      row.observed++;
      row.examples = [...cycle.examples.values(), ...row.examples].slice(0, 8);
      if (cycle.final === "approved") {
        if (cycle.revision) row.revisedAndApproved++;
        else if (cycle.question) row.afterDiscussion++;
        else row.direct++;
      } else if (cycle.revision) row.revisedNotApproved++;
      else row.open++;
      approvals.set(cycle.kind, row);
    }
    return { project: g.project, improvements, approvals: Array.from(approvals.values()).sort((a, b) => b.observed - a.observed || a.feature.localeCompare(b.feature)) };
  }).filter(g => g.improvements.length || g.approvals.length).sort((a, b) => a.project.label.localeCompare(b.project.label));
  return { projects };
}
