import { describe, expect, it } from "vitest";
import { canonicalGithubRepoUrl, githubUrlToRepoId, githubUrlsIn } from "./lib/normalize.ts";

describe("signals URL normalization and privacy split (B1, B2)", () => {
  it("B2: strips trailing sentence punctuation from URLs in prose", () => {
    const urls = githubUrlsIn("Check out https://github.com/acme/tracked. Also see https://github.com/acme/other, nice!");
    expect(urls).toEqual(["https://github.com/acme/tracked", "https://github.com/acme/other"]);
    expect(githubUrlToRepoId("https://github.com/acme/tracked.")).toBe("github__acme_tracked");
  });

  it("B1: reduces deep private bookmark paths and queries to canonical repo root", () => {
    const deep = "https://github.com/someone/untracked/blob/main/SECRET.md?ref=private-token";
    expect(canonicalGithubRepoUrl(deep)).toBe("https://github.com/someone/untracked");
    expect(githubUrlToRepoId(deep)).toBe("github__someone_untracked");
  });
});
