import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { openStore } from "../state.js";

test("the pending answer and saved session survive a fresh server store", async () => {
  const directory = await mkdtemp(join(tmpdir(), "factory-state-"));
  try {
    const file = join(directory, "state.json");
    const store = await openStore(file, "scope");
    store.runs.push({
      id: "task", ticket: "T-1", title: "Test", step: "resume", since: 0, attempts: 0,
      sessionPath: "/saved", issue: "question", report: { kind: "question", detail: "Question?" }, answer: "Per project",
    });
    await store.save();
    const restarted = await openStore(file, "scope");
    expect(restarted.runs[0]).toMatchObject({ step: "resume", sessionPath: "/saved", answer: "Per project" });
    await expect(openStore(file, "other")).rejects.toThrow("another configuration");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
