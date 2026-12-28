import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { actionLabels, replyLabels, type LocalOverview, type PreparedEpisode } from "../insights-contract.js";
import { createCheckoutLookup, discoverSessions, mapLocal, type Checkout } from "./local-files.js";
import { readLocalSession, type LocalSession } from "./local-turns.js";
import type { Attempt, Trace } from "./insights-traces.js";
import type { AnalysisObservation } from "./insights-analysis.js";

const RULE_VERSION = "local-v1";
const DAYS = 30;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const key = (value: string) => value.length <= 512 ? value : `path:${hash(value)}`;
const pathLabel = (path: string) => ({ id: key(path), label: path === homedir() ? "Quick Chats" : basename(path) || path });

function dateKey(at: number) {
  const date = new Date(at);
  return [String(date.getFullYear()).padStart(4, "0"), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function calendar(now: number) {
  const day = new Date(now);
  // Drive the calendar with local date arithmetic, not elapsed 24-hour increments.
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - 2 * DAYS);
  const countFrom = day.valueOf();
  const dates = new Map<string, number>();
  const periods = Array.from({ length: 2 }, (_, period) => {
    const from = day.valueOf();
    const keys = Array.from({ length: DAYS }, (_, i) => {
      const date = dateKey(day.valueOf());
      dates.set(date, period * DAYS + i);
      day.setDate(day.getDate() + 1);
      day.setHours(0, 0, 0, 0);
      return date;
    });
    return { from, range: { start: keys[0]!, end: keys[DAYS - 1]!, daily: new Array<number>(DAYS).fill(0) } };
  });
  return { countFrom, previous: periods[0]!, current: periods[1]!, today: { date: dateKey(now), count: 0 }, dates };
}

/** Prefer saved ancestors to copies when both were selected. Don't open header-referenced paths. */
function originalsFirst(sessions: LocalSession[]) {
  const byFile = new Map(sessions.map(session => [session.file, session]));
  const seen = new Set<string>();
  const ordered: LocalSession[] = [];
  for (const session of sessions) {
    const lineage: LocalSession[] = [];
    for (let node: LocalSession | undefined = session; node && !seen.has(node.file);) {
      seen.add(node.file);
      lineage.push(node);
      node = node.parent ? byFile.get(resolve(dirname(node.file), node.parent)) : undefined;
    }
    for (let node = lineage.pop(); node; node = lineage.pop()) ordered.push(node);
  }
  return ordered;
}

type Result = { overview: LocalOverview; episodes: PreparedEpisode[]; observations: AnalysisObservation[]; traces: Trace[]; attempts: Attempt[] };
type Checkouts = Map<string, Checkout>;
interface LocalIndex { sessions: LocalSession[]; checkouts: Checkouts }

function summarize(sessions: LocalSession[], checkouts: Checkouts, project: string | null, now: number, days: ReturnType<typeof calendar>): Result {
  const { current, previous, today, dates } = days;
  const active = sessions.filter(session => session.prompts.some(prompt => prompt.at >= days.countFrom && prompt.at <= now) || session.traces.some(trace => trace.at <= now) || session.attempts.some(call => call.at <= now));
  const paths = [...new Set(active.map(session => checkouts.get(session.cwd)!.project))].sort();
  const overview: LocalOverview = {
    generatedAt: now, ruleVersion: RULE_VERSION, projects: paths.map(pathLabel), current: current.range, previous: previous.range, today,
    replies: actionLabels.map(action => ({ action, counts: new Array<number>(replyLabels.length).fill(0) })),
  };
  const seen = new Set<string>();
  const cases: { at: number; episode: PreparedEpisode }[] = [];
  const traces = new Map<string, Trace>();
  const attempts = new Map<string, Attempt>();
  const observations: { at: number; value: AnalysisObservation }[] = [];
  // Each persisted user entry belongs to every scope containing a copy, but only once per scope.
  for (const session of originalsFirst(active.filter(session => project === null || key(checkouts.get(session.cwd)!.project) === project))) {
    const checkout = checkouts.get(session.cwd)!;
    const projectLabel = pathLabel(checkout.project);
    const worktree = pathLabel(checkout.worktree);
    const sessionLabel = { id: key(session.id), label: session.name || basename(session.file, ".jsonl") };
    for (const attempt of session.attempts) {
      const date = dateKey(attempt.at);
      if (attempt.at > now || (dates.get(date) ?? -1) < DAYS || attempts.has(attempt.id)) continue;
      attempts.set(attempt.id, { id: attempt.id, date, session: sessionLabel.id, project: projectLabel.id, operation: attempt.operation, failed: attempt.failed,
        ...(attempt.diagnostic && { diagnostic: attempt.diagnostic }) });
    }
    for (const trace of session.traces) {
      const date = dateKey(trace.at);
      if (trace.at > now || (dates.get(date) ?? -1) < DAYS) continue;
      const id = `trace:${hash(JSON.stringify([trace.id, trace.code, trace.detail]))}`;
      if (traces.has(id)) continue;
      traces.set(id, { id, date, project: projectLabel, worktree, session: sessionLabel, tool: trace.tool, code: trace.code,
        detail: trace.detail, failed: true, source: `${pathToFileURL(session.file).href}#L${trace.line}` });
    }
    for (const prompt of session.prompts) {
      if (prompt.at > now || seen.has(prompt.id)) continue;
      const date = dateKey(prompt.at);
      if (date === today.date) {
        seen.add(prompt.id);
        today.count++;
        continue;
      }
      const slot = dates.get(date);
      if (slot === undefined) continue;
      seen.add(prompt.id);
      if (slot < DAYS) {
        previous.range.daily[slot]!++;
        continue;
      }
      current.range.daily[slot - DAYS]!++;
      const match = prompt.match;
      if (match) overview.replies[match.action]!.counts[match.reply]!++;
      if (!match?.evidence && !prompt.observation) continue;
      const source = `${pathToFileURL(session.file).href}#L${prompt.line}`;
      if (source.length > 4096) continue;
      const identity = { id: `episode:${hash(prompt.id)}`, date, project: projectLabel, worktree, session: sessionLabel, source };
      if (prompt.observation) observations.push({ at: prompt.at, value: { ...identity, ...prompt.observation, matched: !!match,
        ...(prompt.parentPrompt && { parentEpisode: `episode:${hash(prompt.parentPrompt)}` }) } });
      const observation = prompt.observation;
      if (!match && observation?.request && observation.assistant.length >= 60 && /\b(?:wrong|broken|missing|forgot|still|instead|revert|doesn['’]t work|did not work|should have)\b/i.test(observation.reply)) {
        cases.push({ at: prompt.at, episode: { ...identity, title: "Follow-up after an unclassified response", evidence: [
          { role: "user", text: observation.request }, { role: "assistant", text: observation.assistant }, { role: "user", text: observation.reply },
        ] } });
      }
      if (match?.evidence) cases.push({ at: prompt.at, episode: {
        ...identity, title: actionLabels[match.action], evidence: match.evidence.map(row => ({ ...row })),
      } });
    }
  }
  cases.sort((a, b) => b.at - a.at || a.episode.id.localeCompare(b.episode.id));
  return { overview, attempts: [...attempts.values()], traces: [...traces.values()], episodes: cases.map(({ episode }) => episode), observations: observations.sort((a, b) => a.at - b.at).map(item => item.value) };
}

interface CachedSession {
  version: string;
  countFrom: number;
  reviewFrom: number;
  session: LocalSession | undefined;
}

export function createInsightsSource(options: { agentDir?: string; clock?: () => number } = {}) {
  const agentDir = options.agentDir ?? (process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"));
  const clock = options.clock ?? Date.now;
  const lookup = createCheckoutLookup();
  let cache = new Map<string, CachedSession>();
  let pending: { countFrom: number; reviewFrom: number; scan: Promise<LocalIndex> } | undefined;

  async function index(countFrom: number, reviewFrom: number, refresh: boolean) {
    // Join ongoing reads (as Activity does), but don't share an index that omitted an earlier period.
    if (pending) {
      if (pending.countFrom <= countFrom && pending.reviewFrom <= reviewFrom) return pending.scan;
      await pending.scan;
      return index(countFrom, reviewFrom, refresh);
    }
    const scan = (async () => {
      const files = await discoverSessions(agentDir);
      const entries = await mapLocal(files, async file => {
        const info = await stat(file).catch(() => undefined);
        if (!info?.isFile()) return undefined;
        const version = `${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
        const hit = cache.get(file);
        if (hit?.version === version && hit.countFrom <= countFrom && hit.reviewFrom <= reviewFrom) return [file, hit] as const;
        const session = await readLocalSession(file, countFrom, reviewFrom);
        return [file, { countFrom, reviewFrom, version, session }] as const;
      });
      cache = new Map(entries.filter(entry => entry !== undefined));
      const sessions = [...cache.values()].flatMap(entry => entry.session ? [entry.session] : []);
      const checkouts = await lookup(sessions.map(session => session.cwd), refresh);
      return { sessions, checkouts };
    })().finally(() => { pending = undefined; });
    pending = { countFrom, reviewFrom, scan };
    return scan;
  }

  return {
    async projectFor(cwd: string) {
      const checkout = (await createCheckoutLookup()([cwd], true)).get(cwd)!;
      return key(checkout.project);
    },
    async scan(project: string | null, refresh = false): Promise<Result> {
      const now = clock();
      const days = calendar(now);
      const { sessions, checkouts } = await index(days.countFrom, days.current.from, refresh);
      return summarize(sessions, checkouts, project, now, days);
    },
  };
}