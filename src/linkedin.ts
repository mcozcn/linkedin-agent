import { LINKEDIN_API_VERSION } from "./config.js";

/**
 * The Posts API reads `commentary` as "little text": reserved characters must be escaped
 * or LinkedIn silently truncates the post at the first one.
 */
export function toLittleText(text: string): string {
  const escaped = text.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
  return escaped.replace(/(^|\s)\\#([\p{L}\p{N}]+)/gmu, (_m, pre: string, tag: string) => `${pre}{hashtag|\\#|${tag}}`);
}

export interface LinkedInClient {
  publish(text: string): Promise<{ urn: string; url: string }>;
}

export function createLinkedInClient(opts: {
  token: string;
  personUrn: string;
  fetchFn?: typeof fetch;
  apiVersion?: string;
}): LinkedInClient {
  const fetchFn = opts.fetchFn ?? fetch;
  return {
    async publish(text) {
      const res = await fetchFn("https://api.linkedin.com/rest/posts", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${opts.token}`,
          "Content-Type": "application/json",
          "LinkedIn-Version": opts.apiVersion ?? LINKEDIN_API_VERSION,
          "X-Restli-Protocol-Version": "2.0.0",
        },
        body: JSON.stringify({
          author: opts.personUrn,
          commentary: toLittleText(text),
          visibility: "PUBLIC",
          distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
          lifecycleState: "PUBLISHED",
          isReshareDisabledByAuthor: false,
        }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.status !== 201) {
        throw new Error(`LinkedIn publish failed (${res.status}): ${(await res.text()).slice(0, 500)}`);
      }
      const urn = res.headers.get("x-restli-id");
      if (!urn) throw new Error("LinkedIn returned 201 without an x-restli-id header; check the profile before re-running");
      return { urn, url: `https://www.linkedin.com/feed/update/${urn}/` };
    },
  };
}
