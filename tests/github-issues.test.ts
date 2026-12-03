import { describe, it, expect, vi } from "vitest";
import { createIssuesClient } from "../src/github-issues.js";

const BASE = "https://api.github.com/repos/me/data/issues";
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

function fakeFetch(route: (url: string, method: string) => Response) {
  return vi.fn(async (url: string | URL, init?: RequestInit) => route(String(url), init?.method ?? "GET"));
}

const client = (f: ReturnType<typeof fakeFetch>) => createIssuesClient({ token: "T", repo: "me/data", fetchFn: f as any });

describe("createIssuesClient", () => {
  it("reads one issue with the token", async () => {
    const f = fakeFetch(() => json({ number: 5, title: "t", body: "b", state: "open", user: { login: "me" }, labels: [], closed_at: null }));
    const issue = await client(f).get(5);
    expect(issue.number).toBe(5);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(`${BASE}/5`);
    expect(init!.headers).toMatchObject({ Authorization: "Bearer T", "X-GitHub-Api-Version": "2022-11-28" });
  });

  it("comments, closes and replaces the body", async () => {
    const f = fakeFetch(() => json({}, 201));
    const c = client(f);
    await c.comment(5, "hello");
    await c.close(5);
    await c.updateBody(5, "[silindi]");
    const calls = f.mock.calls.map(([url, init]) => [String(url), init!.method, JSON.parse(init!.body as string)]);
    expect(calls).toEqual([
      [`${BASE}/5/comments`, "POST", { body: "hello" }],
      [`${BASE}/5`, "PATCH", { state: "closed", state_reason: "completed" }],
      [`${BASE}/5`, "PATCH", { body: "[silindi]" }],
    ]);
  });

  it("lists closed issues with a label across pages", async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ number: i + 1 }));
    const f = fakeFetch((url) => json(url.endsWith("&page=1") ? page1 : [{ number: 101 }]));
    const issues = await client(f).listClosedByLabel("engage");
    expect(issues).toHaveLength(101);
    expect(f.mock.calls.map(([u]) => String(u))).toEqual([
      `${BASE}?state=closed&labels=engage&sort=created&direction=asc&per_page=100&page=1`,
      `${BASE}?state=closed&labels=engage&sort=created&direction=asc&per_page=100&page=2`,
    ]);
  });

  it("lists comments and deletes one (204 No Content)", async () => {
    const f = fakeFetch((_url, method) => (method === "DELETE" ? new Response(null, { status: 204 }) : json([{ id: 9, user: { login: "github-actions[bot]" } }])));
    const c = client(f);
    expect(await c.listComments(5)).toEqual([{ id: 9, user: { login: "github-actions[bot]" } }]);
    await c.deleteComment(9);
    expect(String(f.mock.calls[0][0])).toBe(`${BASE}/5/comments?per_page=100&page=1`);
    expect(String(f.mock.calls[1][0])).toBe(`${BASE}/comments/9`);
    expect(f.mock.calls[1][1]!.method).toBe("DELETE");
  });

  it("throws on API errors", async () => {
    const f = fakeFetch(() => new Response("nope", { status: 404 }));
    await expect(client(f).get(1)).rejects.toThrow("404");
  });
});
