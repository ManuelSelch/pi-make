import { diagnostic, operation, type JournalTrace, type JournalAttempt, type Operation } from "./insights-traces.js";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import type { EvidenceRow } from "../insights-contract.js";
import { isFactorySetup, proposalKind, reviewDecision, type Proposal } from "./insights-analysis.js";

// Order matches actionLabels and replyLabels. Reply categories describe words, not verdicts.
type Action = 0 | 1 | 2;
type Reply = 0 | 1 | 2 | 3 | 4;
type Json = Record<string, unknown>;
const object = (value: unknown): Json | undefined => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Json : undefined;
const string = (value: unknown) => typeof value === "string" && value ? value : undefined;

export interface Prompt {
  id: string;
  at: number;
  line: number;
  match?: { action: Action; reply: Reply; evidence?: EvidenceRow[] };
  parentPrompt?: string;
  observation?: { request: string; assistant: string; reply: string; proposal?: Proposal };
}
export interface LocalSession {
  file: string;
  id: string;
  cwd: string;
  parent?: string;
  name?: string;
  prompts: Prompt[];
  traces: JournalTrace[];
  attempts: JournalAttempt[];
}
interface Match { action: Action; row: EvidenceRow }
interface Turn {
  promptId?: string;
  request?: string;
  rows?: EvidenceRow[];
  match?: Match;
  checks?: string[];
  operations?: Map<string, Operation>;
  response?: string;
  responseId?: string;
  cycle?: Omit<Proposal, "decision">;
}

const MAX_TEXT = 960;
const MAX_AGENT_ROWS = 5;
const MAX_CHECK_CALLS = 32;
const clip = (value: string) => value.length > MAX_TEXT ? value.slice(0, MAX_TEXT - 1) + "…" : value;

function text(content: unknown): string {
  if (typeof content === "string") return clip(content.trim());
  if (!Array.isArray(content)) return "";
  let result = "";
  for (const value of content) {
    const part = object(value);
    if (part?.type !== "text" || typeof part.text !== "string") continue;
    const next = part.text.trim();
    if (!next) continue;
    result += (result ? "\n" : "") + next.slice(0, MAX_TEXT + 1);
    if (result.length > MAX_TEXT) break;
  }
  return clip(result);
}

function time(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) && Math.abs(parsed) <= 8.64e15 ? parsed : undefined;
}

const handoff = /^(?:done[.!:]|changed:\s*(?!nothing\b|none\b)\S|(?:(?:I|I've|We|We've) )?(?:implemented|added|updated|fixed|removed|shipped)\b)/i;
const check = /^(?:(?:verification|validation|checks?):\s*(?:pass|fail|ran|verified|succeeded)|(?:(?:verification|validation|checks?):\s*)?(?:all )?(?:tests?|checks?|lint|typecheck|build)\s+(?:passed|failed|succeeded)|(?:I )?verified\b|(?:I )?ran (?:the )?(?:tests?|checks?)\b)/i;
const plan = /^(?:(?:my |proposed |implementation )?plan(?:\s*:|$)|the plan is\b|here(?:'s| is) (?:the |my |a )plan\b|I (?:plan to|propose)\b|I(?:'ll| will) (?:first|start by)\b)/i;

function statedAction(response: string): Action | undefined {
  // Match assertions or headings, not incidental keywords, quotes, or planned future checks.
  const lines = response.replace(/```[\s\S]*?(?:```|$)/g, "").split("\n")
    .map(line => line.trim().replace(/^(?:[-*] +)?(?:#{1,6} +)?/, "").replaceAll("**", "").replaceAll("’", "'"));
  if (lines.some(line => handoff.test(line))) return 1;
  if (lines.some(line => check.test(line))) return 2;
  if (lines.some(line => plan.test(line))) return 0;
  return undefined;
}

function classify(reply: string): Reply {
  if (/\b(?:does(?:n't| not) work|did(?:n't| not) work|still (?:broken|missing|fail\w*|can(?:not|'t))|fails?|failed|crashes?|not (?:working|visible|there)|(?:I |we )?(?:see|get|got) (?:an? )?error)\b/i.test(reply)) return 3;
  if (/(?:^|[.!?\n]\s*)\s*(?:(?:please|actually)[, ]+)?(?:(?:can|could|would) you\s+|could it\s+)?(?:add|also|change|do|fix|include|make|move|redo|remove|rename|replace|revert|skip|stop|switch|update|use)\b/i.test(reply)) return 2;
  if (/\?|^\s*(?:why|how|what|when|where|who|which)\b/i.test(reply)) return 1;
  if (/^\s*(?:yes\b|approved\b|looks good\b|(?:that |this |it )works\b|ok(?:ay)?\b|thanks\b|go ahead\b|continue\b|proceed\b)/i.test(reply)) return 0;
  return 4;
}

function toolName(value: unknown) {
  return string(value)?.split(".").at(-1)?.replace(/[^a-z0-9_-]/gi, "").slice(0, 60) || "tool";
}

function isCheck(name: string, args?: Json) {
  if (/^(?:test|run_tests|lint|typecheck|verify|check|run_check|pipeline_run|run_pipeline)$/.test(name)) return true;
  const command = string(args?.command);
  return (name === "bash" || name === "terminal" || name === "exec") && command !== undefined &&
    /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|lint|typecheck|build|verify)(?=[:\s]|$)|(?:npx\s+)?(?:vitest|jest|pytest|tsc|eslint)\b|(?:cargo|go)\s+test\b|git\s+diff\s+--check\b)/.test(command.trim());
}

function agentStep(previous: Turn, message: Json, role: "assistant" | "toolResult", entryId: string): Turn {
  const body = text(message.content);
  let checks = previous.checks;
  let action = role === "assistant" ? statedAction(body) : undefined;
  const calls: string[] = [];
  const operations = role === "assistant" ? new Map<string, Operation>() : previous.operations;
  if (role === "assistant" && Array.isArray(message.content)) {
    for (const part of message.content) {
      const call = object(part);
      if (call?.type !== "toolCall") continue;
      const name = toolName(call.name);
      const id = string(call.id);
      const op = operation(name, object(call.arguments));
      if (op && id) operations?.set(id, op);
      if (id && isCheck(name, object(call.arguments))) checks = [...(checks ?? []).slice(1 - MAX_CHECK_CALLS), id];
      if (calls.length < 5) calls.push(`Called ${name}`);
    }
  }
  const name = toolName(message.toolName);
  const callId = string(message.toolCallId);
  if (role === "toolResult" && (isCheck(name) || (callId && checks?.includes(callId)))) action = 2;
  const detail = clip([body, ...calls].filter(Boolean).join("\n")) || (role === "toolResult" && action === 2 ? `Result from ${name}` : "");
  if (!detail) return previous;
  const row: EvidenceRow = { role, text: detail };
  return { ...previous, operations, ...(role === "assistant" && body && { response: body, responseId: entryId }),
    rows: [...(previous.rows ?? []).slice(1 - MAX_AGENT_ROWS), row], checks, match: action === undefined ? previous.match : { action, row } };
}

function observedReply(turn: Turn, followUp: string): Prompt["match"] {
  if (!turn.match) return undefined;
  const { action, row } = turn.match;
  const reply = classify(followUp);
  if (!turn.request || !followUp) return { action, reply };
  const rows = turn.rows ?? [];
  const selected = rows.includes(row) ? rows : [row, ...rows.slice(1)];
  return { action, reply, evidence: [{ role: "user", text: turn.request }, ...selected.map(({ role, text }) => ({ role, text })), { role: "user", text: followUp }] };
}

function parseLine(line: string): Json | undefined {
  try { return object(JSON.parse(line)); }
  catch { return undefined; }
}

/** Read in journal order, carrying conversation state along parent links, never adjacent lines. */
export async function readLocalSession(file: string, countFrom: number, reviewFrom: number): Promise<LocalSession | undefined> {
  const input = createReadStream(file, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  const states = new Map<string, Turn>();
  const empty: Turn = {};
  let session: LocalSession | undefined;
  let sessionStart: number | undefined;
  let lineNumber = 0;
  try {
    for await (const line of lines) {
      lineNumber++;
      const entry = parseLine(line);
      if (lineNumber === 1) {
        const id = string(entry?.id);
        if (entry?.type !== "session" || !id) return undefined;
        sessionStart = time(entry.timestamp);
        session = { file, id, cwd: string(entry.cwd) ?? "", parent: string(entry.parentSession), prompts: [], traces: [], attempts: [] };
        continue;
      }
      if (!session || !entry) continue;
      const id = string(entry.id);
      if (id && states.has(id)) continue;
      const parent = string(entry.parentId);
      const previous = (parent && states.get(parent)) || empty;
      let next = previous;
      const name = entry.type === "session_info" && string(entry.name)?.trim();
      if (name) session.name = clip(name);
      const message = entry.type === "message" ? object(entry.message) : undefined;
      if (message?.role === "user") {
        const at = time(message.timestamp) ?? time(entry.timestamp) ?? sessionStart;
        const followUp = text(message.content);
        const promptId = id ?? `${session.id}:${lineNumber - 1}`;
        const request = previous.request ?? "", assistant = previous.response ?? "";
        const setup = isFactorySetup(followUp);
        const kind = assistant && proposalKind(isFactorySetup(request) ? "" : request, assistant);
        const cycle = previous.cycle ?? (kind && previous.responseId ? { id: previous.responseId, kind, revised: false, discussed: false } : undefined);
        const proposal = !setup && cycle && assistant && followUp ? { ...cycle, decision: reviewDecision(followUp, !!kind) } : undefined;
        if (at !== undefined && at >= countFrom) {
          const review = at >= reviewFrom && !setup;
          session.prompts.push({ id: promptId, ...(previous.promptId && { parentPrompt: previous.promptId }), at, line: lineNumber, match: review ? observedReply(previous, followUp) : undefined,
            observation: review && followUp ? { request, assistant, reply: followUp, ...(proposal && { proposal }) } : undefined });
        }
        next = { promptId, request: followUp, cycle: proposal && (proposal.decision === "question" || proposal.decision === "revision")
          ? { id: proposal.id, kind: proposal.kind, revised: proposal.revised || proposal.decision === "revision", discussed: !!proposal.discussed || proposal.decision === "question" }
          : undefined };
      } else if (message?.role === "assistant" || message?.role === "toolResult") {
        const entryId = id ?? `${session.id}:${lineNumber - 1}`;
        if (message.role === "toolResult") {
          const at = time(message.timestamp) ?? time(entry.timestamp);
          const op = previous.operations?.get(string(message.toolCallId) ?? "");
          const failed = message.isError === true;
          let category: JournalTrace["code"] | undefined;
          if (at !== undefined && at >= reviewFrom && (failed || op === "merge")) {
            const tool = toolName(message.toolName);
            const content = Array.isArray(message.content) ? message.content : [message.content];
            const body = content.map(part => typeof part === "string" ? part : string(object(part)?.text) ?? "").join("\n").slice(0, 32_000);
            for (const failure of diagnostic(tool, body, failed, op)) {
              category = failure.code;
              session.traces.push({ ...failure, id: entryId, at, tool, line: lineNumber, failed: true });
            }
          }
          if (at !== undefined && at >= reviewFrom && op && op !== "merge" && typeof message.isError === "boolean")
            session.attempts.push({ id: entryId, at, operation: op, failed, ...(category && { diagnostic: category }) });
        }
        next = agentStep(previous, message, message.role, entryId);
      }
      if (id) states.set(id, next);
    }
    return session;
  } catch { return undefined; }
  finally {
    lines.close();
    input.destroy();
  }
}