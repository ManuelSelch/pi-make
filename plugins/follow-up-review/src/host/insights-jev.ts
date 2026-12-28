import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { EvidenceRow, Finding, ModelIdentity } from "../insights-contract.js";

type Verdict = Pick<Finding, "outcome" | "pattern">;
type Environment = Record<string, string | undefined>;
interface Provider {
  name: string;
  model: string;
  credentialEnvVar: string;
  acceptsReturnedModel(model: string): boolean;
  submit(serializedRequest: string, credential: string): Promise<unknown>;
}
interface Answers {
  interventionKind: { choice: string };
  effectiveIssue: string;
  flags: readonly string[];
}

const timeoutMs = 30_000;

function project(evidence: readonly EvidenceRow[]) {
  if (evidence.length > 7 || evidence.at(-1)?.role !== "user") throw new Error("Invalid Jev evidence.");
  const entries = evidence.map(({ role, text }, index) => {
    if (!["user", "assistant", "toolResult"].includes(role) || typeof text !== "string" || !text.length || text.length > 960)
      throw new Error("Invalid Jev evidence.");
    return { id: `e${index + 1}`, role, content: [{ type: "text", text, blockIndex: 0 }] };
  });
  return { entries, warnings: [{ code: "earlier_history_omitted" }, { code: "not_context_reconstruction" }], references: [] };
}

async function configure(agentDir: string, fetchImpl: typeof fetch) {
  if (!isAbsolute(agentDir)) throw new Error("Invalid Pi agent directory.");
  const root = join(agentDir, "git", "github.com", "ManuelSelch", "pi-session-analyzer", "src", "episode");
  const load = (file: string): Promise<unknown> => import(pathToFileURL(join(root, file)).href);
  const [providerModule, requestModule, answersModule, infraModule] = await Promise.all([
    load("app/provider.ts"), load("domain/request.ts"), load("domain/answers.ts"), load("infra/providers.ts"),
  ]);
  // The host checkout is a runtime dependency, not a package/build dependency.
  const { resolveProvider, readCredential } = providerModule as {
    resolveProvider(providers: Record<string, Provider>, env: Environment): Provider;
    readCredential(provider: Provider, env: Environment): string;
  };
  const { buildRequest, RUBRIC_VERSION } = requestModule as {
    RUBRIC_VERSION: string;
    buildRequest(projection: ReturnType<typeof project>, model: string): { serializedRequest: string };
  };
  const { validateResponse } = answersModule as {
    validateResponse(response: unknown, acceptsModel: (model: string) => boolean): { answers: Answers };
  };
  const { createProviders } = infraModule as {
    createProviders(options: { fetchImpl: typeof fetch; timeoutMs: number }): Record<string, Provider>;
  };
  if ([resolveProvider, readCredential, buildRequest, validateResponse, createProviders].some(fn => typeof fn !== "function") ||
      typeof RUBRIC_VERSION !== "string" || !RUBRIC_VERSION) throw new Error("Invalid local Jev modules.");

  // Match review_jev.mjs: select OpenRouter unless the host explicitly configures a provider.
  const name = process.env.JEV_PROVIDER?.trim() || "openrouter";
  const providers = createProviders({ fetchImpl, timeoutMs });
  if (!Object.hasOwn(providers, name)) throw new Error("Unknown Jev provider.");
  const provider = resolveProvider(providers, { JEV_PROVIDER: name });
  if (provider.name !== name || typeof provider.model !== "string" || !provider.model ||
      typeof provider.credentialEnvVar !== "string" || !provider.credentialEnvVar ||
      typeof provider.submit !== "function" || typeof provider.acceptsReturnedModel !== "function") throw new Error("Invalid Jev provider.");
  return { provider, model: { provider: provider.name, model: provider.model, rubric: RUBRIC_VERSION },
    readCredential, buildRequest, validateResponse };
}

const issueGroups = new Map([
  ["abstraction_or_intent_mismatch", "Abstraction or intent mismatch"],
  ["explicit_constraint_missed", "Explicit constraint missed"],
  ["unsupported_completion_claim", "Unsupported completion claim"],
  ["speculative_diagnosis", "Speculative diagnosis"],
  ["ownership_or_boundary_confusion", "Ownership or boundary confusion"],
]);

function verdict({ interventionKind, effectiveIssue, flags }: Answers): Verdict {
  const none: Verdict = { outcome: "No clear finding", pattern: null };
  if (flags.length) return none;
  switch (interventionKind.choice) {
    case "clarification": return { outcome: "Clarification", pattern: null };
    case "requirement_change": return { outcome: "New refinement", pattern: null };
    case "correction": {
      if (effectiveIssue === "insufficient_evidence" || effectiveIssue === "not_applicable") return none;
      return {
        outcome: effectiveIssue === "explicit_constraint_missed" ? "Missed requirement" : "Other correction",
        pattern: issueGroups.get(effectiveIssue) ?? null,
      };
    }
    default: return none;
  }
}

async function bounded<T>(signal: AbortSignal, run: (active: AbortSignal) => Promise<T>): Promise<T> {
  const timeout = new AbortController();
  const active = AbortSignal.any([signal, timeout.signal]);
  const failure = () => new Error(signal.aborted ? "Jev review canceled." : "Jev request timed out.");
  if (active.aborted) throw failure();
  let abort = () => {};
  const canceled = new Promise<never>((_resolve, reject) => {
    abort = () => reject(failure());
    active.addEventListener("abort", abort, { once: true });
  });
  const timer = setTimeout(() => timeout.abort(), timeoutMs);
  try { return await Promise.race([canceled, run(active)]); }
  finally {
    clearTimeout(timer);
    active.removeEventListener("abort", abort);
  }
}

export function createInsightsJev(options: { apiKey?: string; agentDir?: string } = {}): {
  describe(): Promise<ModelIdentity | null>;
  submit(model: ModelIdentity, evidence: readonly EvidenceRow[], signal: AbortSignal): Promise<Verdict>;
} {
  const agentDir = options.agentDir ?? (process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"));
  const configuredKey = (provider: { name: string; credentialEnvVar: string }) =>
    (provider.name === "openrouter" ? options.apiKey : undefined) ?? process.env[provider.credentialEnvVar];
  return {
    async describe() {
      try {
        const { model, provider } = await configure(agentDir, async () => { throw new Error("Jev transport is disabled."); });
        return configuredKey(provider)?.trim() ? model : null;
      } catch { return null; }
    },
    submit(model, evidence, signal) {
      return bounded(signal, async active => {
        const projection = project(evidence);
        const config = await configure(agentDir, (input, init) => fetch(input, {
          ...init, signal: init?.signal ? AbortSignal.any([active, init.signal]) : active,
        })).catch(() => { throw new Error("Local Jev setup is unavailable."); });
        active.throwIfAborted();
        if (model.provider !== config.model.provider || model.model !== config.model.model || model.rubric !== config.model.rubric)
          throw new Error("Jev configuration changed; prepare the review again.");
        const { provider } = config;
        let credential: string;
        try {
          credential = config.readCredential(provider, { [provider.credentialEnvVar]: configuredKey(provider) });
        } catch { throw new Error("Jev credentials are missing or invalid."); }
        let request: string;
        try { request = config.buildRequest(projection, config.model.model).serializedRequest; }
        catch { throw new Error("Jev could not build the evidence request."); }
        let response: unknown;
        try { response = await provider.submit(request, credential); }
        catch { throw new Error("Jev request failed."); }
        try { return verdict(config.validateResponse(response, returned => provider.acceptsReturnedModel(returned)).answers); }
        catch { throw new Error("Jev returned an invalid response."); }
      });
    },
  };
}
