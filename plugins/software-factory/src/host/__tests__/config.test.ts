import { expect, test } from "vitest";
import { canonicalGitHubRemote, selectCiWorkflow } from "../config.js";

test("identifies one actual push workflow for the default branch without guessing", () => {
  const relevant = { path: ".github/workflows/tests.yml", source: "on:\n  push:\n    branches: [main]\n  pull_request:" };
  const skipped = { path: ".github/workflows/other.yml", source: "on:\n  push:\n    branches: [dev]" };
  expect(selectCiWorkflow([relevant, skipped], "main")).toBe("tests.yml");
  expect(() => selectCiWorkflow([relevant, { ...relevant, path: ".github/workflows/ci.yml" }], "main")).toThrow("exactly one");
  expect(() => selectCiWorkflow([skipped], "main")).toThrow("exactly one");
  expect(() => selectCiWorkflow([{ path: "path.yml", source: "on:\n  push:\n    paths: ['src/**']" }], "main")).toThrow("Path-filtered");
});

test("normalizes the GitHub target but excludes misleading origins and credentials", () => {
  expect(canonicalGitHubRemote("git@github.com:Owner/Repo.git")).toBe("owner/repo");
  expect(canonicalGitHubRemote("https://github.com.evil.example/owner/repo")).toBeUndefined();
  expect(canonicalGitHubRemote("https://user@github.com/owner/repo")).toBeUndefined();
});
