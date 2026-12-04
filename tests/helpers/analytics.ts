import type { JoinedPost, Measurement } from "../../src/analytics/store.js";
import type { PostRecord } from "../../src/posts.js";

let nextId = 7000000000000000100n;

/** A made-up measured post. `record: null` makes it a post the agent did not publish. */
export function joined(p: {
  date: string;
  measurements: Measurement | Measurement[];
  record?: Partial<PostRecord> | null;
}): JoinedPost {
  const postId = String(nextId++);
  const measurements = Array.isArray(p.measurements) ? p.measurements : [p.measurements];
  const record: PostRecord | null =
    p.record === null
      ? null
      : {
          date: p.date,
          status: "published",
          language: "en",
          topicSummary: `topic ${p.date}`,
          candidate: { id: "idea:1", kind: "idea", title: "t" },
          text: "x",
          reviewAttempts: 1,
          urn: `urn:li:share:${postId}`,
          ...p.record,
        };
  return { metric: { postId, url: `https://www.linkedin.com/posts/jane_x-share-${postId}-Ab`, publishedOn: p.date, measurements }, record };
}

/** A mature agent post with the given engagement rate on 1000 impressions, measured 10 days after publishing. */
export function rated(date: string, rate: number, record: Partial<PostRecord> = {}): JoinedPost {
  const measuredOn = new Date(Date.parse(`${date}T00:00:00Z`) + 10 * 86_400_000).toISOString().slice(0, 10);
  return joined({ date, record, measurements: { measuredOn, impressions: 1000, reactions: Math.round(rate * 1000), comments: 0, reposts: 0 } });
}
