import { describe, it, expect, vi } from "vitest";
import { createLinkedInClient, toLittleText } from "../src/linkedin.js";

describe("toLittleText", () => {
  it("escapes reserved characters", () => {
    expect(toLittleText("f(x) [a] {b} <c> a_b *s* ~t @u | v \\ w")).toBe("f\\(x\\) \\[a\\] \\{b\\} \\<c\\> a\\_b \\*s\\* \\~t \\@u \\| v \\\\ w");
  });
  it("turns standalone hashtags into hashtag elements but leaves C# alone", () => {
    expect(toLittleText("#AI and C# for\n#yapayZeka")).toBe("{hashtag|\\#|AI} and C\\# for\n{hashtag|\\#|yapayZeka}");
  });
});

describe("createLinkedInClient", () => {
  it("posts once with the right headers and body", async () => {
    const f = vi.fn(async (_u: string | URL, _i?: RequestInit) => new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:123" } }));
    const c = createLinkedInClient({ token: "TOK", personUrn: "urn:li:person:abc", fetchFn: f as any, apiVersion: "202611" });
    await expect(c.publish("Hi (all)")).resolves.toEqual({ urn: "urn:li:share:123", url: "https://www.linkedin.com/feed/update/urn:li:share:123/" });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.linkedin.com/rest/posts");
    expect(init!.headers).toMatchObject({ Authorization: "Bearer TOK", "LinkedIn-Version": "202611", "X-Restli-Protocol-Version": "2.0.0" });
    expect(JSON.parse(init!.body as string)).toEqual({
      author: "urn:li:person:abc",
      commentary: "Hi \\(all\\)",
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    });
  });

  it("throws with status and body on failure, without retrying", async () => {
    const f = vi.fn(async () => new Response('{"message":"Unauthorized"}', { status: 401 }));
    const c = createLinkedInClient({ token: "T", personUrn: "urn:li:person:a", fetchFn: f as any });
    await expect(c.publish("x")).rejects.toThrow("401");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("throws when the post id header is missing", async () => {
    const f = vi.fn(async () => new Response(null, { status: 201 }));
    const c = createLinkedInClient({ token: "T", personUrn: "urn:li:person:a", fetchFn: f as any });
    await expect(c.publish("x")).rejects.toThrow("x-restli-id");
  });
});
