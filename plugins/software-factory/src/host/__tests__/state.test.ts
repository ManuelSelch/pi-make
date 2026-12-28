import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { openStore, type Run } from "../state.js";

const cancelled: Run = { id: "task", ticket: "T-1", title: "Test", step: "cancelled", since: 0, attempts: 0 };
const restartedAttempt: Run = { ...cancelled, step: "approval", attemptId: "6d372d45-ccfa-4d70-8b2e-aa6fbcf229bb", since: 1 };

test("reopens both the cancelled and restarted attempts for the same ticket", async () => {
  const directory = await mkdtemp(join(tmpdir(), "factory-state-"));
  try {
    const file = join(directory, "state.json");
    const store = await openStore(file, "scope");
    store.runs.push({ ...cancelled }, { ...restartedAttempt });
    await store.save();

    const reopened = await openStore(file, "scope");

    expect(reopened.runs).toEqual([cancelled, restartedAttempt]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test.each([
  ["original run IDs", cancelled, cancelled],
  ["explicit attempt IDs", restartedAttempt, { ...restartedAttempt, id: "other-task", ticket: "T-2" }],
] as const)("rejects duplicate %s", async (_label, first, second) => {
  const directory = await mkdtemp(join(tmpdir(), "factory-state-"));
  try {
    const file = join(directory, "state.json");
    const store = await openStore(file, "scope");
    store.runs.push({ ...first }, { ...second });
    await store.save();

    await expect(openStore(file, "scope")).rejects.toThrow("Duplicate Factory runs.");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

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
