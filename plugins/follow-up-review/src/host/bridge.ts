import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { batch, cards, type Batch, type Card, type ReviewPython } from "../contract.js";

export interface PreparedReview { batch: Batch; python: ReviewPython }
export interface ReviewBridge {
  prepare(path: string, signal: AbortSignal): Promise<PreparedReview>;
  submit(prepared: PreparedReview, signal: AbortSignal): Promise<Card[]>;
}
export interface ReviewSettings { explanationModel?: string; apiKey?: string }

const setupMessages = {
  bridgePath: "Expected an absolute review bridge path.",
  bridgeMissing: "The local review bridge is missing or unreadable. Check the host setup.",
  pythonPath: "Expected an absolute Python path.",
  pythonUnavailable: "Configured Python could not be run. Check PI_FOLLOW_UP_REVIEW_PYTHON on the host.",
  pythonTooOld: "Configured Python is too old. Follow-up Review requires Python 3.10 or later.",
  pythonNotFound: "No Python 3.10 or later was found in the trusted locations. Install it or set PI_FOLLOW_UP_REVIEW_PYTHON on the host.",
} as const;
export class ReviewSetupError extends Error {
  constructor(reason: keyof typeof setupMessages) { super(setupMessages[reason]); }
}

const trustedPythons = ["/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"];
// The bridge invokes Node by name. Never use the inherited executable search path.
const childPath = [dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter);

function probePython(path: string, signal: AbortSignal): Promise<string | undefined> {
  return new Promise(resolve => {
    // Do not load site modules or honor Python environment overrides for a version check.
    execFile(path, ["-I", "-S", "--version"], { env: { PATH: childPath }, signal, timeout: 5_000, maxBuffer: 1024 }, (error, stdout) => {
      resolve(error ? undefined : /^Python (\d+\.\d+\.\d+)(?:[a-z]+\d+)?$/.exec(stdout.trim())?.[1]);
    });
  });
}

async function selectPython(configured: string | undefined, signal: AbortSignal): Promise<ReviewPython> {
  if (configured !== undefined && !isAbsolute(configured)) throw new ReviewSetupError("pythonPath");
  for (const path of configured === undefined ? trustedPythons : [configured]) {
    signal.throwIfAborted();
    const version = await probePython(path, signal);
    if (!version) continue;
    const [major = 0, minor = 0] = version.split(".").map(Number);
    if (major > 3 || (major === 3 && minor >= 10)) return { path, version };
    if (configured !== undefined) throw new ReviewSetupError("pythonTooOld");
  }
  signal.throwIfAborted();
  throw new ReviewSetupError(configured === undefined ? "pythonNotFound" : "pythonUnavailable");
}

async function checkBridge(script: string) {
  if (!isAbsolute(script)) throw new ReviewSetupError("bridgePath");
  try {
    if ((await stat(script)).isFile()) {
      await access(script, constants.R_OK);
      return;
    }
  } catch { /* Report only the setup category, not the underlying error. */ }
  throw new ReviewSetupError("bridgeMissing");
}

function run(python: string, args: string[], input: string | undefined, env: NodeJS.ProcessEnv, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = execFile(python, args, { env, signal, timeout: 180_000, maxBuffer: 2_000_000 },
      (error, stdout) => {
        if (error) { reject(new Error("Local review bridge failed.")); return; }
        try { resolve(JSON.parse(stdout)); }
        catch { reject(new Error("Local review bridge returned invalid data.")); }
      });
    child.stdin?.on("error", () => { /* Completion is reported by execFile. */ });
    child.stdin?.end(input);
  });
}

export function createLocalBridge(settings: ReviewSettings = {}): ReviewBridge {
  const script = process.env.PI_FOLLOW_UP_REVIEW_BRIDGE
    || join(process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"), "scripts", "worktree-analysis", "plugin_review.py");
  const configuredPython = process.env.PI_FOLLOW_UP_REVIEW_PYTHON;
  const apiKey = settings.apiKey ?? process.env.OPENROUTER_API_KEY;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: childPath,
    PI_FOLLOW_UP_MODEL: settings.explanationModel ?? process.env.PI_FOLLOW_UP_MODEL,
  };
  delete env.OPENROUTER_API_KEY;

  return {
    async prepare(path, signal) {
      await checkBridge(script);
      const python = await selectPython(configuredPython, signal);
      const payload = await run(python.path, [script, "prepare", "--", path], undefined, env, signal);
      return { python, batch: batch.parse(payload) };
    },
    async submit(prepared, signal) {
      const payload = await run(prepared.python.path, [script, "submit-approved"], JSON.stringify(prepared.batch),
        { ...env, OPENROUTER_API_KEY: apiKey }, signal);
      return cards.parse(payload);
    },
  };
}
