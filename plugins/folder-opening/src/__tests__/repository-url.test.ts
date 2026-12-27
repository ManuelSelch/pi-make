import { expect, test } from "vitest";
import { parseRepositoryUrl, repositoryCloneContract } from "../repository-clone.js";

test.each([" https://github.com/acme/field-notes.git ", "git@github.com:acme/field-notes.git", "ssh://dev@git.example.net:2222/acme/field-notes.git"])
  ("derives the checkout directory from %s", url => {
    expect(parseRepositoryUrl(url)).toEqual({ url: url.trim(), name: "field-notes" });
  });

test.each([
  "https://token@github.com/acme/repo.git", "https://@github.com/acme/repo.git", "ssh://git:token@host/acme/repo",
  "file:///tmp/project", "ext::command", "http://host/repo", "https://host/foo/..", "https://host/%2e%2e",
  "https://host/repo?secret=token", "https://host/repo#ref", "git@host:foo\\bar", "git@-oProxyCommand:repo",
])("rejects unsupported, ambiguous, or credential-bearing URLs: %s", url => {
  expect(parseRepositoryUrl(url)).toBeUndefined();
});

test("rejects a client-selected destination", () => {
  expect(() => repositoryCloneContract.methods.start.input.parse({
    id: "a".repeat(32), url: "https://github.com/acme/repo", destination: "/etc",
  })).toThrow();
});
