import { dirname, delimiter } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createPlugin } from "../../catalog/host.js";
import { createLocalBridge } from "../bridge.js";

const bridgePath = "/agent/plugin_review.py";
const trustedPath = [dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter);
const batch = { version: 1, worktree: "/sample", model: "example/model", provider: "openrouter", eligible: 0, cases: [] };
const reviewBatch = { ...batch, eligible: 1, cases: [{ id: "1", evidence: [{ kind: "User feedback", source: "file:///sample.jsonl#L3", quote: "Not there" }],
  jevPacket: [{ role: "user", text: "Not there" }] }] };
const { access, execFile, stat, end } = vi.hoisted(() => ({
  access: vi.fn(), execFile: vi.fn(), stat: vi.fn(), end: vi.fn(),
}));
vi.mock("node:child_process", async importOriginal => ({ ...await importOriginal<typeof import("node:child_process")>(), execFile }));
vi.mock("node:fs/promises", async importOriginal => ({ ...await importOriginal<typeof import("node:fs/promises")>(), access, stat }));

let signal: AbortSignal;
beforeEach(() => {
  signal = new AbortController().signal;
  vi.stubEnv("PI_FOLLOW_UP_REVIEW_PYTHON", undefined);
  vi.stubEnv("PI_FOLLOW_UP_REVIEW_BRIDGE", bridgePath);
  vi.stubEnv("PI_FOLLOW_UP_MODEL", "env/model");
  vi.stubEnv("OPENROUTER_API_KEY", "env-key");
  vi.stubEnv("JEV_PROVIDER", "typesafe");
  vi.stubEnv("PATH", "/untrusted/bin");
  access.mockResolvedValue(undefined);
  stat.mockResolvedValue({ isFile: () => true });
  execFile.mockImplementation((_file, args, _options, callback) => {
    callback(null, args.includes("--version") ? "Python 3.12.8\n" : JSON.stringify(args.includes("submit-approved") ? [] : batch));
    return { stdin: { on: vi.fn(), end } };
  });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

function probe(executable: string, version: string) {
  execFile.mockImplementationOnce((file, args, options, callback) => {
    expect(file).toBe(executable);
    expect(args).toContain("--version");
    expect(options.env.PATH).toBe(trustedPath);
    expect(options.env.OPENROUTER_API_KEY).toBeUndefined();
    callback(null, version);
    return {};
  });
}

test("probes fixed interpreter paths and skips an old Python", async () => {
  execFile.mockImplementationOnce((file, _args, _options, callback) => {
    expect(file).toBe("/opt/homebrew/bin/python3");
    callback(new Error("missing"));
    return {};
  });
  probe("/usr/local/bin/python3", "Python 3.9.9");
  probe("/usr/bin/python3", "Python 3.10.0");

  await expect(createLocalBridge().prepare("/sample", signal)).resolves.toEqual({
    batch, python: { path: "/usr/bin/python3", version: "3.10.0" },
  });
  expect(execFile).toHaveBeenLastCalledWith("/usr/bin/python3", [bridgePath, "prepare", "--", "/sample"],
    expect.objectContaining({ signal, env: expect.objectContaining({ PATH: trustedPath, PI_FOLLOW_UP_MODEL: "env/model" }) }), expect.any(Function));
  expect(execFile.mock.calls[3]![2].env.OPENROUTER_API_KEY).toBeUndefined();
});

test("uses saved settings and passes the key only to the approved subprocess", async () => {
  vi.stubEnv("PI_FOLLOW_UP_REVIEW_PYTHON", "/trusted/bin/python3");
  probe("/trusted/bin/python3", "Python 3.12.8");
  execFile.mockImplementationOnce((_file, _args, options, callback) => {
    callback(null, JSON.stringify({ ...reviewBatch, model: options.env.PI_FOLLOW_UP_MODEL }));
    return {};
  });
  const { plugin } = createPlugin({ getSession: async () => ({ projectPath: "/sample" }) }, { explanationModel: "saved/model", apiKey: "saved-key" });
  const provide = vi.fn();
  plugin.host().setup({ signal, provide, consume: vi.fn(), onCleanup: vi.fn() });
  const handlers = provide.mock.lastCall?.[1];

  const preview = await handlers.prepare({ sessionId: "sample" });
  expect(preview).toEqual({ ok: true, value: {
    jobId: expect.any(String), python: { path: "/trusted/bin/python3", version: "3.12.8" }, batch: { ...reviewBatch, model: "saved/model" },
  } });
  expect(execFile).toHaveBeenCalledTimes(2);
  expect(execFile.mock.calls[1]![2].env).toMatchObject({ PI_FOLLOW_UP_MODEL: "saved/model", JEV_PROVIDER: "typesafe" });
  expect(execFile.mock.calls[1]![2].env.OPENROUTER_API_KEY).toBeUndefined();

  await handlers.approve({ sessionId: "sample", jobId: preview.value.jobId });

  expect(execFile).toHaveBeenLastCalledWith("/trusted/bin/python3", [bridgePath, "submit-approved"], expect.objectContaining({
    signal: expect.any(AbortSignal), env: expect.objectContaining({ PATH: trustedPath, PI_FOLLOW_UP_MODEL: "saved/model", OPENROUTER_API_KEY: "saved-key", JEV_PROVIDER: "typesafe" }),
  }), expect.any(Function));
  expect(end).toHaveBeenLastCalledWith(JSON.stringify({ ...reviewBatch, model: "saved/model" }));
});

test("passes the host key to approved work when no key is saved", async () => {
  const bridge = createLocalBridge({ explanationModel: "saved/model" });
  const prepared = await bridge.prepare("/sample", signal);

  await bridge.submit(prepared, signal);

  expect(execFile.mock.lastCall?.[2].env.OPENROUTER_API_KEY).toBe("env-key");
});

test("refuses a relative Python executable without spawning", async () => {
  vi.stubEnv("PI_FOLLOW_UP_REVIEW_PYTHON", "bin/python3");

  await expect(createLocalBridge().prepare("/sample", signal)).rejects.toThrow("Expected an absolute Python path.");
  expect(execFile).not.toHaveBeenCalled();
});

test("rejects an old explicit Python without falling back", async () => {
  vi.stubEnv("PI_FOLLOW_UP_REVIEW_PYTHON", "/trusted/bin/python3");
  probe("/trusted/bin/python3", "Python 3.9.9");

  await expect(createLocalBridge().prepare("/sample", signal)).rejects.toThrow("Configured Python is too old. Worktree review requires Python 3.10 or later.");
  expect(execFile).toHaveBeenCalledTimes(1);
});

test("reports a missing bridge without disclosing the path or OS error", async () => {
  stat.mockRejectedValue(new Error(`/secret${bridgePath}`));

  await expect(createLocalBridge().prepare("/sample", signal)).rejects.toThrow(/^The local review bridge is missing or unreadable\. Check the host setup\.$/);
  expect(execFile).not.toHaveBeenCalled();
});

test("discards child errors and stderr and never returns invalid output", async () => {
  execFile.mockImplementationOnce((_file, _args, _options, callback) => { callback(null, "Python 3.12.8"); return {}; });
  execFile.mockImplementationOnce((_file, _args, _options, callback) => {
    callback(new Error("secret"), "session excerpt", "env-key");
    return {};
  });

  await expect(createLocalBridge().prepare("/sample", signal)).rejects.toThrow(/^Local review bridge failed\.$/);
});
