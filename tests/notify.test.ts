import { describe, it, expect, vi } from "vitest";
import { createConsoleNotifier, createGithubNotifier } from "../src/notify.js";

function fakeGithub(openIssues: { title: string; pull_request?: object }[] = []) {
  return vi.fn(async (url: string | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method === "GET") return new Response(JSON.stringify(openIssues));
    if (method === "POST") return new Response(JSON.stringify({ number: 7 }), { status: 201 });
    return new Response("{}", { status: 200 });
  });
}

describe("createGithubNotifier", () => {
  it("opens an issue", async () => {
    const f = fakeGithub();
    await createGithubNotifier({ token: "T", repo: "me/data", fetchFn: f as any }).notify({ title: "Hello", body: "B" });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/me/data/issues");
    expect(JSON.parse(init!.body as string)).toEqual({ title: "Hello", body: "B" });
    expect(init!.headers).toMatchObject({ Authorization: "Bearer T" });
  });

  it("closes the issue when asked", async () => {
    const f = fakeGithub();
    await createGithubNotifier({ token: "T", repo: "me/data", fetchFn: f as any }).notify({ title: "Hi", body: "B", close: true });
    const [url, init] = f.mock.calls[1];
    expect(url).toBe("https://api.github.com/repos/me/data/issues/7");
    expect(init!.method).toBe("PATCH");
    expect(JSON.parse(init!.body as string)).toEqual({ state: "closed", state_reason: "completed" });
  });

  it("skips a duplicate open issue when dedupe is set, ignoring PRs", async () => {
    const dup = fakeGithub([{ title: "Token expires" }]);
    await createGithubNotifier({ token: "T", repo: "me/data", fetchFn: dup as any }).notify({ title: "Token expires", body: "B", dedupe: true });
    expect(dup).toHaveBeenCalledTimes(1); // only the GET

    const pr = fakeGithub([{ title: "Token expires", pull_request: {} }]);
    await createGithubNotifier({ token: "T", repo: "me/data", fetchFn: pr as any }).notify({ title: "Token expires", body: "B", dedupe: true });
    expect(pr).toHaveBeenCalledTimes(2); // GET + POST
  });

  it("throws on API errors", async () => {
    const f = vi.fn(async () => new Response("no", { status: 403 }));
    await expect(createGithubNotifier({ token: "T", repo: "me/data", fetchFn: f as any }).notify({ title: "x", body: "y" })).rejects.toThrow("403");
  });
});

describe("createConsoleNotifier", () => {
  it("logs the title and body", async () => {
    const lines: string[] = [];
    await createConsoleNotifier((l) => lines.push(l)).notify({ title: "T", body: "B" });
    expect(lines.join("\n")).toContain("T");
    expect(lines.join("\n")).toContain("B");
  });
});
