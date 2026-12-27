import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { openStore } from "../state.js";

test("overlapping saves keep the pending answer and interrupted turn across restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "factory-state-"));
  try {
    const file = join(directory, "state.json");
    const store = await openStore(file, "scope");
    store.runs.push({
      id: "task", ticket: "T-1", title: "Test", step: "resume", since: 0, attempts: 0,
      sessionPath: "/saved", issue: "question", report: { kind: "question", detail: "Question?" }, answer: "Per project",
    });
    const firstWrite = store.save();
    store.runs.push({ id: "second", ticket: "T-2", title: "Second", step: "implement", since: 0, attempts: 0, inTurn: true });
    await Promise.all([firstWrite, store.save()]);
    const restarted = await openStore(file, "scope");
    expect(restarted.runs[0]).toMatchObject({ step: "resume", sessionPath: "/saved", answer: "Per project" });
    expect(restarted.runs[1]).toMatchObject({ id: "second", step: "implement", inTurn: true });
    await expect(openStore(file, "other")).rejects.toThrow("another configuration");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
