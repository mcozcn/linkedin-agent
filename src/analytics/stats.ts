import { addDays } from "../config.js";
import type { CandidateKind, Language } from "../types.js";
import type { JoinedPost, Measurement } from "./store.js";

/** A post's numbers count once it has a measurement at least this many days after it was published. */
export const MATURE_DAYS = 7;
/** Baselines and groups cover the last 8 weeks. */
export const WINDOW_DAYS = 56;
/** A group with fewer posts is "veri az" and never used for a suggestion or a hint. */
export const MIN_GROUP_POSTS = 3;
/** A group is "good" or "weak" only when it is at least this many percent above or below the baseline. */
export const THRESHOLD_PCT = 25;
export const UNTAGGED = "etiketsiz";

export interface PostStat {
  postId: string;
  url: string;
  publishedOn: string;
  /** True for a post the agent did not publish. */
  external: boolean;
  language: Language | null;
  source: CandidateKind | null;
  tags: string[];
  topic: string;
  measuredOn: string;
  impressions: number;
  engagements: number;
  /** engagements / impressions, 0 when there are no impressions. */
  rate: number;
  /** True when no measurement is MATURE_DAYS after publishing yet ("henüz erken"); such posts stay out of averages. */
  early: boolean;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** reactions + comments + reposts; the export's total only when it gives no breakdown. */
export function engagementsOf(m: Measurement): number {
  if (m.reactions === undefined && m.comments === undefined && m.reposts === undefined) return m.engagements ?? 0;
  return (m.reactions ?? 0) + (m.comments ?? 0) + (m.reposts ?? 0);
}

/**
 * One stat per post with a known publish date. "first-mature" (for averages): the first measurement MATURE_DAYS or more
 * after publishing, else the latest one marked early. "latest" (for the ingest note): the newest measurement, early when
 * it is under MATURE_DAYS after publishing.
 */
export function postStats(joined: JoinedPost[], pick: "first-mature" | "latest" = "first-mature"): PostStat[] {
  const out: PostStat[] = [];
  for (const { metric, record } of joined) {
    const publishedOn = record?.date ?? metric.publishedOn;
    if (!publishedOn || !metric.measurements.length) continue;
    const latest = metric.measurements[metric.measurements.length - 1];
    const mature =
      pick === "latest"
        ? daysBetween(publishedOn, latest.measuredOn) >= MATURE_DAYS ? latest : undefined
        : metric.measurements.find((m) => daysBetween(publishedOn, m.measuredOn) >= MATURE_DAYS);
    const m = mature ?? latest;
    const engagements = engagementsOf(m);
    out.push({
      postId: metric.postId,
      url: metric.url,
      publishedOn,
      external: record === null,
      language: record?.language ?? null,
      source: record?.candidate.kind ?? null,
      tags: record ? (record.topicTags?.length ? record.topicTags : [UNTAGGED]) : [],
      topic: record?.topicSummary ?? "",
      measuredOn: m.measuredOn,
      impressions: m.impressions,
      engagements,
      rate: m.impressions > 0 ? engagements / m.impressions : 0,
      early: !mature,
    });
  }
  return out;
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** Mature agent posts published in the WINDOW_DAYS before `today`. */
export function inWindow(stats: PostStat[], today: string): PostStat[] {
  const from = addDays(today, -WINDOW_DAYS);
  return stats.filter((s) => !s.external && !s.early && s.publishedOn >= from && s.publishedOn < today);
}

/** The average engagement rate of the last 8 weeks, or null without data. */
export function baseline(stats: PostStat[], today: string): number | null {
  return mean(inWindow(stats, today).map((s) => s.rate));
}

/** Percent difference to the baseline, rounded; null when there is no baseline to compare with. */
export function deltaPct(rate: number, base: number | null): number | null {
  return base ? Math.round((rate / base - 1) * 100) : null;
}

export type Dimension = "source" | "language" | "weekday" | "tag";
export type Verdict = "good" | "weak" | "average" | "few";

export interface GroupStat {
  dimension: Dimension;
  key: string;
  posts: number;
  meanRate: number;
  deltaPct: number | null;
  verdict: Verdict;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DIMENSIONS: Dimension[] = ["source", "language", "weekday", "tag"];

function keysOf(s: PostStat, d: Dimension): string[] {
  if (d === "source") return s.source ? [s.source] : [];
  if (d === "language") return s.language ? [s.language] : [];
  if (d === "weekday") return [WEEKDAYS[new Date(`${s.publishedOn}T00:00:00Z`).getUTCDay()]];
  return s.tags;
}

export function verdictOf(posts: number, delta: number | null): Verdict {
  if (posts < MIN_GROUP_POSTS) return "few";
  if (delta !== null && delta >= THRESHOLD_PCT) return "good";
  if (delta !== null && delta <= -THRESHOLD_PCT) return "weak";
  return "average";
}

/** Groups of the last 8 weeks' mature agent posts, each against the 8-week baseline. */
export function groupStats(stats: PostStat[], today: string): GroupStat[] {
  const window = inWindow(stats, today);
  const base = mean(window.map((s) => s.rate));
  const out: GroupStat[] = [];
  for (const dimension of DIMENSIONS) {
    const buckets = new Map<string, number[]>();
    for (const s of window) for (const key of keysOf(s, dimension)) buckets.set(key, [...(buckets.get(key) ?? []), s.rate]);
    const groups = [...buckets].map(([key, rates]): GroupStat => {
      const meanRate = mean(rates)!;
      const delta = deltaPct(meanRate, base);
      return { dimension, key, posts: rates.length, meanRate, deltaPct: delta, verdict: verdictOf(rates.length, delta) };
    });
    out.push(...groups.sort((a, b) => b.posts - a.posts || a.key.localeCompare(b.key)));
  }
  return out;
}

export interface MonthSummary {
  /** YYYY-MM */
  month: string;
  posts: number;
  impressions: number;
  meanRate: number | null;
  /** Agent posts of the month without a mature measurement yet. */
  early: number;
}

/** Agent posts published in `month` (YYYY-MM). */
export function monthSummary(stats: PostStat[], month: string): MonthSummary {
  const ofMonth = stats.filter((s) => !s.external && s.publishedOn.startsWith(`${month}-`));
  const mature = ofMonth.filter((s) => !s.early);
  return {
    month,
    posts: mature.length,
    impressions: mature.reduce((a, s) => a + s.impressions, 0),
    meanRate: mean(mature.map((s) => s.rate)),
    early: ofMonth.length - mature.length,
  };
}

export interface MonthChange {
  posts: number;
  impressionsPct: number | null;
  ratePct: number | null;
}

/** Change against the previous month; a percent is null when the previous month has nothing to compare with. */
export function monthChange(cur: MonthSummary, prev: MonthSummary): MonthChange {
  return {
    posts: cur.posts - prev.posts,
    impressionsPct: prev.impressions ? Math.round((cur.impressions / prev.impressions - 1) * 100) : null,
    ratePct: cur.meanRate !== null && prev.meanRate ? Math.round((cur.meanRate / prev.meanRate - 1) * 100) : null,
  };
}

/** YYYY-MM of the month before `month` (YYYY-MM). */
export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

const HINT_DIMENSIONS: Dimension[] = ["source", "tag"];
const MAX_HINT_LINES = 3;
const SOURCE_NAMES: Record<string, string> = { idea: "the author's idea inbox", github: "GitHub activity", rss: "RSS news" };

export function signedPct(n: number): string {
  return `${n > 0 ? "+" : ""}${n}%`;
}

/**
 * At most 3 lines for the topic selector, only from groups with enough posts that are at least 25% off the baseline.
 * Only topic source and topic tag: day, time and language order are not the selector's choice.
 */
export function performanceHint(groups: GroupStat[]): string[] {
  return groups
    .filter((g) => HINT_DIMENSIONS.includes(g.dimension) && (g.verdict === "good" || g.verdict === "weak") && g.deltaPct !== null)
    .sort((a, b) => Math.abs(b.deltaPct!) - Math.abs(a.deltaPct!))
    .slice(0, MAX_HINT_LINES)
    .map((g) => {
      const what = g.dimension === "source" ? `Topics from ${SOURCE_NAMES[g.key] ?? g.key}` : `Topic tag "${g.key}"`;
      return `${what}: ${signedPct(g.deltaPct!)} engagement rate against the 8-week average (${g.posts} posts).`;
    });
}
