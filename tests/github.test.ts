import { describe, it, expect, vi } from "vitest";
import { fetchGithubCandidates } from "../src/sources/github.js";

const now = new Date("2026-12-03T06:00:00Z");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function fakeFetch() {
  return vi.fn(async (url: string | URL, _init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/search/commits")) {
      return json({
        items: [
          { commit: { message: "Add retry to webhook sender\n\nlong body" }, repository: { full_name: "octo/api" } },
          { commit: { message: "Merge branch 'main'" }, repository: { full_name: "octo/api" } },
          { commit: { message: "Fix flaky test" }, repository: { full_name: "octo/api" } },
          { commit: { message: "Init" }, repository: { full_name: "octo/cli" } },
        ],
      });
    }
    return json({
      items: [{ number: 12, title: "Stream tool results", body: "Why: latency", html_url: "https://github.com/octo/api/pull/12", repository_url: "https://api.github.com/repos/octo/api" }],
    });
  });
}

describe("fetchGithubCandidates", () => {
  it("queries both searches with the date window and token", async () => {
    const f = fakeFetch();
    await fetchGithubCandidates({ user: "octo", repos: ["*"], lookbackDays: 7 }, { token: "T", now, fetchFn: f as any });
    const urls = f.mock.calls.map((c) => decodeURIComponent(String(c[0])));
    expect(urls[0]).toContain("/search/commits?q=author:octo author-date:>=2026-11-26");
    expect(urls[0]).toContain("&sort=author-date&order=desc");
    expect(urls[1]).toContain("/search/issues?q=type:pr author:octo is:merged merged:>=2026-11-26");
    expect((f.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer T" });
  });

  it("limits the search to listed repos", async () => {
    const f = fakeFetch();
    await fetchGithubCandidates({ user: "octo", repos: ["octo/api", "octo/cli"], lookbackDays: 7 }, { token: "T", now, fetchFn: f as any });
    expect(decodeURIComponent(String(f.mock.calls[0][0]))).toContain("repo:octo/api repo:octo/cli");
  });

  it("groups commits by repo, drops merge commits, and adds PRs, without naming any repo", async () => {
    const c = await fetchGithubCandidates({ user: "octo", repos: ["*"], lookbackDays: 7 }, { token: "T", now, fetchFn: fakeFetch() as any });
    expect(c).toEqual([
      { id: "github:commits:1", kind: "github", title: "Recent commits in one of my projects", detail: "- Add retry to webhook sender\n- Fix flaky test" },
      { id: "github:commits:2", kind: "github", title: "Recent commits in one of my projects", detail: "- Init" },
      { id: "github:pr:1", kind: "github", title: "Stream tool results", detail: "Why: latency" },
    ]);
    expect(JSON.stringify(c)).not.toMatch(/octo|github\.com/);
  });

  it("throws with the status on an API error", async () => {
    const f = vi.fn(async () => json({ message: "Bad credentials" }, 401));
    await expect(fetchGithubCandidates({ user: "octo", repos: ["*"], lookbackDays: 7 }, { token: "T", now, fetchFn: f as any })).rejects.toThrow("401");
  });
});
