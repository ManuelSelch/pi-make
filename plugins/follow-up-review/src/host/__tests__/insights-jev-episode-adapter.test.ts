// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EvidenceRow } from "../../insights-contract.js";
import { createInsightsJev } from "../insights-jev.js";

const openrouter = { provider: "openrouter", model: "fake/jev", rubric: "fake-rubric" };
const typesafe = { provider: "typesafe", model: "fake-jev", rubric: "fake-rubric" };
const evidence: readonly EvidenceRow[] = [
  { role: "assistant", text: "  Done.\n" },
  { role: "user", text: "Please keep the original limit." },
];
const fetch = vi.fn<typeof globalThis.fetch>();
let agentDir: string;

beforeEach(async () => {
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("JEV_PROVIDER", undefined);
  vi.stubEnv("OPENROUTER_API_KEY", undefined);
  vi.stubEnv("TYPESAFE_API_KEY", undefined);
  agentDir = await mkdtemp(join(tmpdir(), "insights-jev-adapter-"));
  const root = join(agentDir, "git", "github.com", "ManuelSelch", "pi-session-analyzer");
  for (const dir of ["app", "domain", "infra"]) await mkdir(join(root, "src", "episode", dir), { recursive: true });
  await writeFile(join(root, "package.json"), '{"type":"module"}');
  for (const [file, contents] of Object.entries({
    "app/provider.ts": `
      export const resolveProvider = (providers, env) => providers[env.JEV_PROVIDER];
      export function readCredential(provider, env) {
        const value = env[provider.credentialEnvVar];
        if (!value) throw new Error('secret credential error');
        return value;
      }`,
    "domain/request.ts": `
      export const RUBRIC_VERSION = 'fake-rubric';
      export const buildRequest = (projection, model) => ({ serializedRequest: JSON.stringify({ projection, model }) });`,
    "domain/answers.ts": `
      export function validateResponse(envelope, acceptsReturnedModel) {
        if (!acceptsReturnedModel(envelope.model) || !envelope.answers) throw new Error('secret response');
        return envelope;
      }`,
    "infra/providers.ts": `
      export const createProviders = ({ fetchImpl }) => Object.fromEntries([
        ['openrouter', 'fake/jev', 'OPENROUTER_API_KEY'], ['typesafe', 'fake-jev', 'TYPESAFE_API_KEY'],
      ].map(([name, model, credentialEnvVar]) => [name, {
        name, model, credentialEnvVar, acceptsReturnedModel: returned => returned === model,
        submit: async (body, key) => (await fetchImpl('https://fake.invalid/' + name, {
          body, headers: { authorization: 'Bearer ' + key }, signal: new AbortController().signal,
        })).json(),
      }]));`,
  })) await writeFile(join(root, "src", "episode", file), contents);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetch.mockReset();
  await rm(agentDir, { recursive: true, force: true });
});

function reply(model = openrouter.model, choice = "correction", effectiveIssue = "explicit_constraint_missed", flags: string[] = []) {
  fetch.mockResolvedValueOnce(Response.json({ model, answers: { interventionKind: { choice }, effectiveIssue, flags } }));
}

const signal = () => new AbortController().signal;

function hangTransport() {
  return new Promise<AbortSignal>(resolve => {
    fetch.mockImplementationOnce((_url, init) => {
      resolve(init!.signal!);
      return new Promise(() => {});
    });
  });
}

test("describes configured metadata without sending a request and reports missing credentials", async () => {
  const apiKey = vi.fn(() => "saved-key");
  const adapter = createInsightsJev({ agentDir, get apiKey() { return apiKey(); } });
  await expect(adapter.describe()).resolves.toEqual(openrouter);
  expect(apiKey).toHaveBeenCalledOnce();
  await expect(createInsightsJev({ agentDir }).describe()).resolves.toBeNull();
  expect(fetch).not.toHaveBeenCalled();

  await expect(createInsightsJev({ agentDir: join(agentDir, "missing") }).describe()).resolves.toBeNull();
  vi.stubEnv("JEV_PROVIDER", "__proto__");
  await expect(adapter.describe()).resolves.toBeNull();
});

test("submits only the exact consented role/text and uses the saved OpenRouter key", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "host-key");
  const adapter = createInsightsJev({ agentDir, apiKey: "saved-key" });
  const rows = [{ ...evidence[0]!, source: "file:///private/session", path: "/private/worktree" }, evidence[1]!];
  reply();

  await expect(adapter.submit(openrouter, rows, signal())).resolves.toEqual({
    outcome: "Missed requirement", pattern: "Explicit constraint missed",
  });
  expect(fetch.mock.calls[0]?.[0]).toBe("https://fake.invalid/openrouter");
  const request = fetch.mock.calls[0]?.[1];
  expect(request?.headers).toEqual({ authorization: "Bearer saved-key" });
  expect(JSON.parse(String(request?.body))).toEqual({ model: openrouter.model, projection: {
    entries: evidence.map(({ role, text }, index) => ({ id: `e${index + 1}`, role, content: [{ type: "text", text, blockIndex: 0 }] })),
    warnings: [{ code: "earlier_history_omitted" }, { code: "not_context_reconstruction" }], references: [],
  } });
});

test("preserves host fallback and uses only the TypeSafe key for TypeSafe", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "host-key");
  reply();
  await createInsightsJev({ agentDir }).submit(openrouter, evidence, signal());
  expect(fetch.mock.lastCall?.[1]?.headers).toEqual({ authorization: "Bearer host-key" });

  vi.stubEnv("JEV_PROVIDER", " typesafe ");
  vi.stubEnv("TYPESAFE_API_KEY", "typesafe-key");
  const adapter = createInsightsJev({ agentDir, apiKey: "saved-key" });
  await expect(adapter.describe()).resolves.toEqual(typesafe);
  reply(typesafe.model);
  await adapter.submit(typesafe, evidence, signal());
  expect(fetch.mock.lastCall?.[1]?.headers).toEqual({ authorization: "Bearer typesafe-key" });
});

test("rejects changed metadata, missing credentials and invalid evidence before transport", async () => {
  const adapter = createInsightsJev({ agentDir });
  for (const identity of [typesafe, { ...openrouter, model: "stale" }, { ...openrouter, rubric: "stale" }])
    await expect(adapter.submit(identity, evidence, signal())).rejects.toThrow(/^Jev configuration changed; prepare the review again\.$/);
  await expect(adapter.submit(openrouter, evidence.slice(0, 1), signal())).rejects.toThrow(/^Invalid Jev evidence\.$/);
  await expect(adapter.submit(openrouter, evidence, signal())).rejects.toThrow(/^Jev credentials are missing or invalid\.$/);
  expect(fetch).not.toHaveBeenCalled();
});

test("validates returned model and maps rubric answers without promoting ambiguous corrections", async () => {
  const adapter = createInsightsJev({ agentDir, apiKey: "saved-key" });
  reply("wrong-model");
  await expect(adapter.submit(openrouter, evidence, signal())).rejects.toThrow(/^Jev returned an invalid response\.$/);
  for (const [choice, issue, flags, outcome, pattern] of [
    ["requirement_change", "not_applicable", [], "New refinement", null],
    ["clarification", "not_applicable", [], "Clarification", null],
    ["decision_response", "not_applicable", [], "No clear finding", null],
    ["correction", "unsupported_completion_claim", [], "Other correction", "Unsupported completion claim"],
    ["correction", "explicit_constraint_missed", ["contradictory_answers"], "No clear finding", null],
    ["correction", "insufficient_evidence", ["insufficient_evidence"], "No clear finding", null],
  ] as const) {
    reply(openrouter.model, choice, issue, [...flags]);
    await expect(adapter.submit(openrouter, evidence, signal())).resolves.toEqual({ outcome, pattern });
  }
  fetch.mockRejectedValueOnce(new Error("credential, response body, and private path"));
  await expect(adapter.submit(openrouter, evidence, signal())).rejects.toThrow(/^Jev request failed\.$/);
});

test("aborts before transport or while it is in flight, without exposing the abort reason", async () => {
  const adapter = createInsightsJev({ agentDir, apiKey: "saved-key" });
  const canceled = AbortSignal.abort("secret reason");
  await expect(adapter.submit(openrouter, evidence, canceled)).rejects.toThrow(/^Jev review canceled\.$/);
  expect(fetch).not.toHaveBeenCalled();

  const controller = new AbortController();
  const started = hangTransport();
  const rejected = expect(adapter.submit(openrouter, evidence, controller.signal)).rejects.toThrow(/^Jev review canceled\.$/);
  const transportSignal = await started;
  controller.abort("secret reason");
  await rejected;
  expect(transportSignal.aborted).toBe(true);
});

test("bounds a hanging submission and aborts its transport at the deadline", async () => {
  vi.useFakeTimers();
  const started = hangTransport();
  const adapter = createInsightsJev({ agentDir, apiKey: "saved-key" });
  const rejected = expect(adapter.submit(openrouter, evidence, signal())).rejects.toThrow(/^Jev request timed out\.$/);
  const transportSignal = await started;
  await vi.advanceTimersByTimeAsync(30_000);
  await rejected;
  expect(transportSignal.aborted).toBe(true);
});
