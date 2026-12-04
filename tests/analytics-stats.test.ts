import { describe, it, expect } from "vitest";
import {
  baseline,
  engagementsOf,
  groupStats,
  monthChange,
  monthSummary,
  performanceHint,
  postStats,
  previousMonth,
  UNTAGGED,
  verdictOf,
} from "../src/analytics/stats.js";
import { joined, rated } from "./helpers/analytics.js";

const TODAY = "2026-12-07";

describe("postStats", () => {
  it("computes the rate from reactions + comments + reposts, or the total when there is no breakdown", () => {
    expect(engagementsOf({ measuredOn: "2026-12-01", impressions: 100, reactions: 3, comments: 2, reposts: 1, engagements: 99 })).toBe(6);
    expect(engagementsOf({ measuredOn: "2026-12-01", impressions: 100, engagements: 9 })).toBe(9);
    expect(engagementsOf({ measuredOn: "2026-12-01", impressions: 100 })).toBe(0);
    const [s] = postStats([joined({ date: "2026-11-02", measurements: { measuredOn: "2026-11-12", impressions: 200, reactions: 8, comments: 1, reposts: 1 } })]);
    expect(s).toMatchObject({ impressions: 200, engagements: 10, rate: 0.05, early: false, external: false, language: "en", source: "idea" });
    const [zero] = postStats([joined({ date: "2026-11-02", measurements: { measuredOn: "2026-11-12", impressions: 0, reactions: 0 } })]);
    expect(zero.rate).toBe(0);
  });

  it("uses the first measurement at least 7 days after publishing", () => {
    const [s] = postStats([
      joined({
        date: "2026-11-02",
        measurements: [
          { measuredOn: "2026-11-05", impressions: 50, reactions: 1 },
          { measuredOn: "2026-11-09", impressions: 100, reactions: 5 },
          { measuredOn: "2026-11-30", impressions: 400, reactions: 8 },
        ],
      }),
    ]);
    expect(s).toMatchObject({ measuredOn: "2026-11-09", impressions: 100, early: false });
  });

  it("picks the newest measurement for the ingest note", () => {
    const post = joined({
      date: "2026-11-02",
      measurements: [
        { measuredOn: "2026-11-09", impressions: 100, reactions: 5 },
        { measuredOn: "2026-11-30", impressions: 400, reactions: 8 },
      ],
    });
    expect(postStats([post], "latest")[0]).toMatchObject({ measuredOn: "2026-11-30", impressions: 400, early: false });
    const young = joined({ date: "2026-11-28", measurements: { measuredOn: "2026-11-30", impressions: 40 } });
    expect(postStats([young], "latest")[0]).toMatchObject({ measuredOn: "2026-11-30", early: true });
  });

  it("marks a post without a 7-day measurement as early and shows its latest numbers", () => {
    const [s] = postStats([
      joined({ date: "2026-12-01", measurements: [{ measuredOn: "2026-12-03", impressions: 50 }, { measuredOn: "2026-12-07", impressions: 90 }] }),
    ]);
    expect(s).toMatchObject({ measuredOn: "2026-12-07", impressions: 90, early: true });
  });

  it("tags old records as etiketsiz and keeps posts not by the agent apart", () => {
    const [old, tagged, ext] = postStats([
      rated("2026-11-02", 0.05),
      rated("2026-11-03", 0.05, { topicTags: ["testing"] }),
      joined({ date: "2026-11-04", record: null, measurements: { measuredOn: "2026-11-20", impressions: 10 } }),
    ]);
    expect(old.tags).toEqual([UNTAGGED]);
    expect(tagged.tags).toEqual(["testing"]);
    expect(ext).toMatchObject({ external: true, tags: [], language: null, source: null, topic: "" });
  });

  it("handles empty data", () => {
    expect(postStats([])).toEqual([]);
    expect(baseline([], TODAY)).toBeNull();
    expect(groupStats([], TODAY)).toEqual([]);
    expect(performanceHint([])).toEqual([]);
    expect(monthSummary([], "2026-11")).toEqual({ month: "2026-11", posts: 0, impressions: 0, meanRate: null, early: 0 });
  });
});

describe("groups", () => {
  it("averages the last 8 weeks of mature agent posts only", () => {
    const stats = postStats([
      rated("2026-10-01", 0.5), // older than 8 weeks
      rated("2026-11-02", 0.04),
      rated("2026-11-03", 0.02),
      joined({ date: "2026-12-05", measurements: { measuredOn: "2026-12-06", impressions: 10, reactions: 9 } }), // early
      joined({ date: "2026-11-04", record: null, measurements: { measuredOn: "2026-11-20", impressions: 10, reactions: 9 } }), // not by the agent
    ]);
    expect(baseline(stats, TODAY)).toBeCloseTo(0.03);
  });

  it("marks groups under 3 posts as few, and good or weak only at 25% or more off the average", () => {
    expect(verdictOf(2, 80)).toBe("few");
    expect(verdictOf(3, 25)).toBe("good");
    expect(verdictOf(3, 24)).toBe("average");
    expect(verdictOf(3, -25)).toBe("weak");
    expect(verdictOf(3, null)).toBe("average");

    const stats = postStats([
      rated("2026-11-02", 0.06, { topicTags: ["testing"] }), // Monday
      rated("2026-11-09", 0.06, { topicTags: ["testing"] }), // Monday
      rated("2026-11-16", 0.06, { topicTags: ["testing"] }), // Monday
      rated("2026-11-03", 0.02, { topicTags: ["career"], language: "tr", candidate: { id: "rss:a", kind: "rss", title: "t" } }),
      rated("2026-11-10", 0.02, { topicTags: ["career"], language: "tr", candidate: { id: "rss:b", kind: "rss", title: "t" } }),
      rated("2026-11-17", 0.02, { topicTags: ["career", "testing"], language: "tr", candidate: { id: "rss:c", kind: "rss", title: "t" } }),
    ]);
    const groups = groupStats(stats, TODAY);
    const find = (d: string, k: string) => groups.find((g) => g.dimension === d && g.key === k)!;
    // baseline 0.04
    expect(find("tag", "testing")).toMatchObject({ posts: 4, deltaPct: 25, verdict: "good" });
    expect(find("tag", "career")).toMatchObject({ posts: 3, deltaPct: -50, verdict: "weak" });
    expect(find("source", "idea")).toMatchObject({ posts: 3, deltaPct: 50, verdict: "good" });
    expect(find("language", "tr")).toMatchObject({ posts: 3, deltaPct: -50, verdict: "weak" });
    expect(find("weekday", "Monday")).toMatchObject({ posts: 3, verdict: "good" });
    expect(find("weekday", "Tuesday")).toMatchObject({ posts: 3, verdict: "weak" });
    expect(groups.map((g) => g.dimension)).toEqual(["source", "source", "language", "language", "weekday", "weekday", "tag", "tag"]);
  });
});

describe("performanceHint", () => {
  it("gives at most 3 lines from sufficient source and tag groups beyond the threshold, largest first", () => {
    const g = (dimension: any, key: string, posts: number, deltaPct: number) => ({ dimension, key, posts, meanRate: 0, deltaPct, verdict: verdictOf(posts, deltaPct) });
    const lines = performanceHint([
      g("tag", "testing", 4, 30),
      g("tag", "career", 3, -60),
      g("tag", "rust", 2, 200), // few
      g("tag", "ai", 5, 10), // within the threshold
      g("source", "github", 3, 40),
      g("source", "rss", 3, -26),
      g("language", "tr", 5, -70), // not the selector's choice
      g("weekday", "Friday", 5, 90),
    ]);
    expect(lines).toEqual([
      'Topic tag "career": -60% engagement rate against the 8-week average (3 posts).',
      "Topics from GitHub activity: +40% engagement rate against the 8-week average (3 posts).",
      'Topic tag "testing": +30% engagement rate against the 8-week average (4 posts).',
    ]);
  });
});

describe("months", () => {
  it("summarises a month's mature agent posts and the change to the month before", () => {
    const stats = postStats([
      rated("2026-10-05", 0.02),
      rated("2026-10-12", 0.04),
      rated("2026-11-02", 0.06),
      joined({ date: "2026-11-30", measurements: { measuredOn: "2026-12-02", impressions: 10 } }),
      joined({ date: "2026-11-10", record: null, measurements: { measuredOn: "2026-11-20", impressions: 5000 } }),
    ]);
    const nov = monthSummary(stats, "2026-11");
    const oct = monthSummary(stats, "2026-10");
    expect(nov).toEqual({ month: "2026-11", posts: 1, impressions: 1000, meanRate: 0.06, early: 1 });
    expect(oct).toMatchObject({ posts: 2, impressions: 2000 });
    expect(oct.meanRate).toBeCloseTo(0.03);
    expect(monthChange(nov, oct)).toEqual({ posts: -1, impressionsPct: -50, ratePct: 100 });
    expect(monthChange(nov, monthSummary(stats, "2026-09"))).toEqual({ posts: 1, impressionsPct: null, ratePct: null });
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(previousMonth("2026-11")).toBe("2026-10");
  });
});
