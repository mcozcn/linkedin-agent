import { describe, it, expect, vi } from "vitest";
import { buildAuthUrl, exchangeCode, expiresAt, fetchPersonUrn, parseRepoArg } from "../src/linkedin-auth.js";

describe("linkedin auth helpers", () => {
  it("builds the authorization URL", () => {
    const u = new URL(buildAuthUrl("CID", "STATE"));
    expect(u.origin + u.pathname).toBe("https://www.linkedin.com/oauth/v2/authorization");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      response_type: "code", client_id: "CID", redirect_uri: "http://localhost:8765/callback", state: "STATE", scope: "openid profile w_member_social",
    });
  });

  it("exchanges the code for a token", async () => {
    const f = vi.fn(async (_u: any, _i?: RequestInit) => new Response(JSON.stringify({ access_token: "AT", expires_in: 5184000 })));
    await expect(exchangeCode({ code: "C", clientId: "I", clientSecret: "S", fetchFn: f as any })).resolves.toEqual({ accessToken: "AT", expiresIn: 5184000 });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://www.linkedin.com/oauth/v2/accessToken");
    expect(Object.fromEntries(new URLSearchParams(init!.body as string))).toEqual({
      grant_type: "authorization_code", code: "C", client_id: "I", client_secret: "S", redirect_uri: "http://localhost:8765/callback",
    });
  });

  it("throws on a failed exchange", async () => {
    const f = vi.fn(async () => new Response('{"error":"invalid_grant"}', { status: 400 }));
    await expect(exchangeCode({ code: "C", clientId: "I", clientSecret: "S", fetchFn: f as any })).rejects.toThrow("400");
  });

  it("rejects a token response without a usable token or expiry", async () => {
    const bodies = [{}, { access_token: "", expires_in: 100 }, { access_token: "AT" }, { access_token: "AT", expires_in: 0 }, { access_token: "AT", expires_in: "100" }];
    for (const body of bodies) {
      const f = vi.fn(async () => new Response(JSON.stringify(body)));
      await expect(exchangeCode({ code: "C", clientId: "I", clientSecret: "S", fetchFn: f as any }), JSON.stringify(body)).rejects.toThrow(/token response/i);
    }
  });

  it("reads the person URN from userinfo", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ sub: "abc123" })));
    await expect(fetchPersonUrn("AT", f as any)).resolves.toBe("urn:li:person:abc123");
  });

  it("rejects a userinfo response without a subject", async () => {
    for (const body of [{}, { sub: "" }, { sub: 42 }]) {
      const f = vi.fn(async () => new Response(JSON.stringify(body)));
      await expect(fetchPersonUrn("AT", f as any), JSON.stringify(body)).rejects.toThrow(/sub/);
    }
  });

  it("computes expiry and parses --repo", () => {
    expect(expiresAt(new Date("2026-12-03T00:00:00Z"), 86400)).toBe("2026-12-04T00:00:00.000Z");
    expect(parseRepoArg(["--repo", "me/linkedin-data"])).toBe("me/linkedin-data");
    expect(() => parseRepoArg([])).toThrow("--repo");
    expect(() => parseRepoArg(["--repo", "not a repo"])).toThrow("--repo");
  });
});
