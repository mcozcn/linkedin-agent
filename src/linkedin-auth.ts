export const REDIRECT_URI = "http://localhost:8765/callback";
export const SCOPES = ["openid", "profile", "w_member_social"];

export function buildAuthUrl(clientId: string, state: string): string {
  const params = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT_URI, state, scope: SCOPES.join(" ") });
  return `https://www.linkedin.com/oauth/v2/authorization?${params}`;
}

export async function exchangeCode(args: { code: string; clientId: string; clientSecret: string; fetchFn?: typeof fetch }): Promise<{ accessToken: string; expiresIn: number }> {
  const fetchFn = args.fetchFn ?? fetch;
  const res = await fetchFn("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code: args.code, client_id: args.clientId, client_secret: args.clientSecret, redirect_uri: REDIRECT_URI }).toString(),
  });
  if (!res.ok) throw new Error(`Token exchange failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const json = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
  // Never echo the body: it may hold a token.
  if (typeof json.access_token !== "string" || json.access_token === "") throw new Error("Token response has no access_token");
  if (typeof json.expires_in !== "number" || !Number.isFinite(json.expires_in) || json.expires_in <= 0) {
    throw new Error("Token response has no positive expires_in");
  }
  return { accessToken: json.access_token, expiresIn: json.expires_in };
}

export async function fetchPersonUrn(token: string, fetchFn: typeof fetch = fetch): Promise<string> {
  const res = await fetchFn("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`userinfo failed (${res.status})`);
  const { sub } = (await res.json()) as { sub?: unknown };
  if (typeof sub !== "string" || sub === "") throw new Error("userinfo response has no sub");
  return `urn:li:person:${sub}`;
}

export function expiresAt(now: Date, expiresInSeconds: number): string {
  return new Date(now.getTime() + expiresInSeconds * 1000).toISOString();
}

export function parseRepoArg(argv: string[]): string {
  const i = argv.indexOf("--repo");
  const repo = i >= 0 ? argv[i + 1] : undefined;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Pass the private data repo: npm run auth -- --repo <owner/name>");
  return repo;
}
