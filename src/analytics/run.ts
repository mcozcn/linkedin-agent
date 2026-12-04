import type { AskJson } from "../claude.js";
import { localDate } from "../config.js";
import type { Notifier } from "../notify.js";
import { loadPosts } from "../posts.js";
import { loadSettings } from "../settings.js";
import type { LocalGit } from "./local.js";
import { buildMonthlyReport, formatIngestNote } from "./report.js";
import type { MetricsBatch, MetricsSource } from "./source.js";
import { baseline, postStats } from "./stats.js";
import { joinPosts, loadMetrics, mergeBatch, METRICS_PATH, saveMetrics } from "./store.js";

export interface IngestDeps {
  source: MetricsSource;
  dataDir: string;
  now: Date;
  git: LocalGit;
  /** Opens the note issue with the user's own GitHub auth; null when no token is available. */
  notifier: Notifier | null;
  /** The user's terminal. */
  out: (line: string) => void;
}

export interface IngestResult {
  status: "failed" | "done";
  read: number;
  changed: number;
  failures: { label: string; message: string }[];
  issue: "opened" | "skipped" | "failed" | "none";
}

/**
 * `npm run ingest -- <file.xlsx> ...` on the user's computer. Every file is parsed first; if any fails, nothing is
 * pulled, written, committed or opened. Otherwise the numbers are merged into analytics/metrics.json, which alone is
 * committed and pushed, and the note is printed and opened as a closed issue. The export files are never copied,
 * moved or deleted, so they never reach GitHub.
 */
export async function runIngest(d: IngestDeps): Promise<IngestResult> {
  const settings = await loadSettings(d.dataDir);
  const today = localDate(d.now, settings.timezone);

  const batches: MetricsBatch[] = [];
  const failures: IngestResult["failures"] = [];
  for (const p of await d.source.pending(today)) {
    try {
      batches.push(await p.load());
    } catch (err) {
      failures.push({ label: p.label, message: (err as Error).message });
    }
  }
  if (failures.length) return { status: "failed", read: 0, changed: 0, failures, issue: "none" };

  d.git.pullRebase(d.dataDir);
  let metrics = await loadMetrics(d.dataDir);
  const changed = new Set<string>();
  for (const batch of batches) {
    const merged = mergeBatch(metrics, batch);
    metrics = merged.metrics;
    for (const id of merged.changed) changed.add(id);
  }
  if (changed.size) {
    await saveMetrics(d.dataDir, metrics);
    d.git.commitAndPush(d.dataDir, [METRICS_PATH], `analytics: ingest ${batches.length} export(s)`);
    d.out(`Pushed ${METRICS_PATH}: ${changed.size} post(s) with new numbers.`);
  } else {
    d.out(`No new numbers; ${METRICS_PATH} is unchanged and nothing was committed.`);
  }

  const joined = joinPosts(metrics, await loadPosts(d.dataDir));
  const note = formatIngestNote({
    measuredOn: batches.map((b) => b.measuredOn),
    changed: postStats(joined.filter((j) => changed.has(j.metric.postId)), "latest"),
    base: baseline(postStats(joined), today),
    skippedRows: batches.reduce((n, b) => n + b.skippedRows, 0),
  });
  d.out(`\n${note.title}\n\n${note.body}`);

  let issue: IngestResult["issue"] = "skipped";
  if (!d.notifier) {
    d.out("No GitHub token, so the note issue was skipped. The numbers are pushed.");
  } else {
    try {
      await d.notifier.notify({ ...note, close: true });
      issue = "opened";
    } catch (err) {
      issue = "failed";
      d.out(`The note issue could not be opened (${(err as Error).message}). The numbers are pushed.`);
    }
  }
  return { status: "done", read: batches.length, changed: changed.size, failures: [], issue };
}

export interface ReportDeps {
  askJson: AskJson;
  notifier: Notifier;
  dataDir: string;
  now: Date;
  /** True for a manual run. A scheduled run (every Monday) only reports on the first Monday of the month. */
  anyDay: boolean;
  log: (line: string) => void;
}

export interface ReportResult {
  status: "skipped" | "opened";
  sufficient: boolean;
  learnings: number;
}

/** First Monday of a month: the scheduled Monday run whose local date is day 1–7. GitHub cron cannot say "first Monday" (it ORs day-of-month and day-of-week). */
export function isFirstWeekOfMonth(today: string): boolean {
  return Number(today.slice(8, 10)) <= 7;
}

/** `npm run report`: opens the monthly report issue for the previous month. Logs counts only. */
export async function runReport(d: ReportDeps): Promise<ReportResult> {
  const settings = await loadSettings(d.dataDir);
  const today = localDate(d.now, settings.timezone);
  if (!d.anyDay && !isFirstWeekOfMonth(today)) {
    d.log(`report: skipped, ${today} is not in the first week of the month`);
    return { status: "skipped", sufficient: false, learnings: 0 };
  }
  const stats = postStats(joinPosts(await loadMetrics(d.dataDir), await loadPosts(d.dataDir)));
  const report = await buildMonthlyReport({ askJson: d.askJson, stats, today });
  await d.notifier.notify({ title: report.title, body: report.body, dedupe: true });
  d.log(`report: opened, ${report.sufficient ? "enough data" : "not enough data"}, ${report.learnings} learning(s)`);
  return { status: "opened", sufficient: report.sufficient, learnings: report.learnings };
}
