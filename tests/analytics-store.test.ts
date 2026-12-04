import { describe, it, expect } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MetricsBatch } from "../src/analytics/source.js";
import { emptyMetrics, joinPosts, loadMetrics, mergeBatch, METRICS_PATH, postIdFromUrn, saveMetrics } from "../src/analytics/store.js";
import type { PostRecord } from "../src/posts.js";

const ID_A = "7000000000000000001";
const ID_B = "7000000000000000002";
const url = (id: string) => `https://www.linkedin.com/posts/jane_x-share-${id}-Ab`;

const batch = (measuredOn: string, rows: Partial<MetricsBatch["rows"][number]>[]): MetricsBatch => ({
  measuredOn,
  skippedRows: 0,
  rows: rows.map((r) => ({ postId: ID_A, url: url(r.postId ?? ID_A), publishedOn: "2026-11-02", impressions: 100, reactions: 3, comments: 1, reposts: 0, ...r })),
});

const record = (date: string, urn?: string): PostRecord => ({
  date,
  status: "published",
  language: "en",
  topicSummary: `topic ${date}`,
  candidate: { id: "idea:1", kind: "idea", title: "t" },
  text: "x",
  reviewAttempts: 1,
  ...(urn ? { urn, url: "https://www.linkedin.com/feed/update/" + urn } : {}),
});

describe("metrics store", () => {
  it("starts empty, saves and loads analytics/metrics.json", async () => {
    const dir = await mkdtemp(join(tmpdir(), "la-store-"));
    expect(await loadMetrics(dir)).toEqual(emptyMetrics());
    const { metrics } = mergeBatch(emptyMetrics(), batch("2026-12-04", [{}]));
    expect(await saveMetrics(dir, metrics)).toBe(METRICS_PATH);
    expect(await loadMetrics(dir)).toEqual(metrics);
    expect(await readFile(join(dir, METRICS_PATH), "utf8")).toMatch(/\n$/);
  });

  it("fails loudly on a malformed metrics file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "la-store-"));
    await mkdir(join(dir, "analytics"));
    await writeFile(join(dir, METRICS_PATH), JSON.stringify({ version: 1, posts: [{ postId: "x" }] }));
    await expect(loadMetrics(dir)).rejects.toThrow("Malformed analytics/metrics.json");
    await writeFile(join(dir, METRICS_PATH), "{ not json");
    await expect(loadMetrics(dir)).rejects.toThrow("Malformed analytics/metrics.json");
  });

  it("rethrows read errors other than a missing file instead of treating them as empty", async () => {
    const dir = await mkdtemp(join(tmpdir(), "la-store-"));
    await mkdir(join(dir, METRICS_PATH), { recursive: true }); // a directory where the file should be: EISDIR
    await expect(loadMetrics(dir)).rejects.toThrow(/EISDIR/);
  });

  it("adds dated measurements and keeps the same post + measured date once", () => {
    const first = mergeBatch(emptyMetrics(), batch("2026-12-04", [{}, { postId: ID_B, publishedOn: "2026-11-20" }]));
    expect(first.changed).toEqual([ID_A, ID_B]);
    const again = mergeBatch(first.metrics, batch("2026-12-04", [{}, { postId: ID_B, publishedOn: "2026-11-20" }]));
    expect(again.changed).toEqual([]);
    expect(again.metrics).toEqual(first.metrics);
    expect(again.metrics.posts[0].measurements).toHaveLength(1);
  });

  it("replaces a same-day measurement whose counts changed, and adds a later one", () => {
    const first = mergeBatch(emptyMetrics(), batch("2026-12-04", [{}]));
    const fixed = mergeBatch(first.metrics, batch("2026-12-04", [{ impressions: 150 }]));
    expect(fixed.changed).toEqual([ID_A]);
    expect(fixed.metrics.posts[0].measurements).toEqual([{ measuredOn: "2026-12-04", impressions: 150, reactions: 3, comments: 1, reposts: 0 }]);
    const later = mergeBatch(fixed.metrics, batch("2026-12-11", [{ impressions: 400 }]));
    expect(later.metrics.posts[0].measurements.map((m) => m.measuredOn)).toEqual(["2026-12-04", "2026-12-11"]);
  });

  it("keeps posts in publish-date order and measurements in date order, whatever the ingest order", () => {
    const late = mergeBatch(emptyMetrics(), batch("2026-12-11", [{ postId: ID_B, publishedOn: "2026-11-20" }]));
    const early = mergeBatch(late.metrics, batch("2026-12-04", [{ postId: ID_B, publishedOn: "2026-11-20" }, { postId: ID_A, publishedOn: "2026-11-02" }]));
    expect(early.metrics.posts.map((p) => p.postId)).toEqual([ID_A, ID_B]);
    expect(early.metrics.posts[1].measurements.map((m) => m.measuredOn)).toEqual(["2026-12-04", "2026-12-11"]);
  });

  it("matches published records by the urn's numeric id and keeps other posts as not by the agent", () => {
    expect(postIdFromUrn(`urn:li:share:${ID_A}`)).toBe(ID_A);
    expect(postIdFromUrn("u")).toBeNull();
    const { metrics } = mergeBatch(emptyMetrics(), batch("2026-12-04", [{}, { postId: ID_B, publishedOn: "2026-11-20" }]));
    const publishing: PostRecord = { ...record("2026-11-20", `urn:li:share:${ID_B}`), status: "publishing" };
    const joined = joinPosts(metrics, [record("2026-11-02", `urn:li:share:${ID_A}`), publishing, record("2026-11-03")]);
    expect(joined.map((j) => [j.metric.postId, j.record?.date ?? null])).toEqual([
      [ID_A, "2026-11-02"],
      [ID_B, null],
    ]);
  });
});
