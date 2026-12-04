import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { PostRecord } from "../posts.js";
import type { MetricsBatch, MetricsRow } from "./source.js";

export const METRICS_PATH = "analytics/metrics.json";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const count = z.number().int().nonnegative();

const MeasurementSchema = z.object({
  measuredOn: day,
  impressions: count,
  membersReached: count.optional(),
  reactions: count.optional(),
  comments: count.optional(),
  reposts: count.optional(),
  engagements: count.optional(),
  saves: count.optional(),
  sends: count.optional(),
});
export type Measurement = z.infer<typeof MeasurementSchema>;

const MetricPostSchema = z.object({
  postId: z.string().regex(/^\d+$/),
  url: z.string(),
  publishedOn: day.nullable(),
  measurements: z.array(MeasurementSchema),
});
export type MetricPost = z.infer<typeof MetricPostSchema>;

export const MetricsFileSchema = z.object({
  version: z.literal(1),
  posts: z.array(MetricPostSchema),
});
export type MetricsFile = z.infer<typeof MetricsFileSchema>;

export function emptyMetrics(): MetricsFile {
  return { version: 1, posts: [] };
}

export async function loadMetrics(dataDir: string): Promise<MetricsFile> {
  let raw: string;
  try {
    raw = await readFile(join(dataDir, METRICS_PATH), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return emptyMetrics();
    throw err;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Malformed ${METRICS_PATH}: ${(err as Error).message}`);
  }
  const parsed = MetricsFileSchema.safeParse(json);
  if (!parsed.success) throw new Error(`Malformed ${METRICS_PATH}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

export async function saveMetrics(dataDir: string, metrics: MetricsFile): Promise<string> {
  const path = join(dataDir, METRICS_PATH);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(metrics, null, 2) + "\n");
  return METRICS_PATH;
}

function measurementOf(row: MetricsRow, measuredOn: string): Measurement {
  const { postId: _id, url: _url, publishedOn: _published, ...counts } = row;
  return { measuredOn, ...counts };
}

const COUNT_KEYS = ["impressions", "membersReached", "reactions", "comments", "reposts", "engagements", "saves", "sends"] as const;
const sameCounts = (a: Measurement, b: Measurement) => COUNT_KEYS.every((k) => a[k] === b[k]);

const byPublished = (a: MetricPost, b: MetricPost) =>
  (a.publishedOn ?? "9999-99-99").localeCompare(b.publishedOn ?? "9999-99-99") || a.postId.localeCompare(b.postId);

/**
 * Adds a batch as dated measurements. The same post and measured date is kept once (the newer values win),
 * so ingesting the same export twice changes nothing. Returns the ids of posts that got a new or changed measurement.
 */
export function mergeBatch(metrics: MetricsFile, batch: MetricsBatch): { metrics: MetricsFile; changed: string[] } {
  const posts = new Map(metrics.posts.map((p) => [p.postId, { ...p, measurements: [...p.measurements] }]));
  const changed = new Set<string>();
  for (const row of batch.rows) {
    const post = posts.get(row.postId) ?? { postId: row.postId, url: row.url, publishedOn: row.publishedOn, measurements: [] };
    if (row.publishedOn) post.publishedOn = row.publishedOn;
    if (row.url) post.url = row.url;
    const next = measurementOf(row, batch.measuredOn);
    const at = post.measurements.findIndex((m) => m.measuredOn === batch.measuredOn);
    if (at === -1) {
      post.measurements.push(next);
      changed.add(row.postId);
    } else if (!sameCounts(post.measurements[at], next)) {
      post.measurements[at] = next;
      changed.add(row.postId);
    }
    post.measurements.sort((a, b) => a.measuredOn.localeCompare(b.measuredOn));
    posts.set(row.postId, post);
  }
  return { metrics: { version: 1, posts: [...posts.values()].sort(byPublished) }, changed: [...changed] };
}

/** The numeric id at the end of an urn such as urn:li:share:7000000000000000001. */
export function postIdFromUrn(urn: string): string | null {
  return /:(\d+)$/.exec(urn)?.[1] ?? null;
}

export interface JoinedPost {
  metric: MetricPost;
  /** The agent's record for this post, or null for a post the agent did not publish ("agent dışı"). */
  record: PostRecord | null;
}

/**
 * Matches measured posts to the agent's published records by the urn's numeric id. Matching happens on read,
 * not on ingest, so a record whose urn is fixed by hand later is matched without rewriting metrics.json.
 */
export function joinPosts(metrics: MetricsFile, posts: PostRecord[]): JoinedPost[] {
  const records = new Map<string, PostRecord>();
  for (const p of posts) {
    const id = p.status === "published" && p.urn ? postIdFromUrn(p.urn) : null;
    if (id) records.set(id, p);
  }
  return metrics.posts.map((metric) => ({ metric, record: records.get(metric.postId) ?? null }));
}
