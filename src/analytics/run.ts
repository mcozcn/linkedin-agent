import type { AskJson } from "../claude.js";
import { localDate } from "../config.js";
import type { Notifier } from "../notify.js";
import { loadPosts } from "../posts.js";
import { loadSettings } from "../settings.js";
import { LocalGitError, type LocalGit } from "./local.js";
import { buildMonthlyReport, formatIngestNote } from "./report.js";
import type { MetricsBatch, MetricsSource } from "./source.js";
import { baseline, postStats } from "./stats.js";
import { joinPosts, loadMetrics, mergeBatch, METRICS_PATH, saveMetrics } from "./store.js";

export interface IngestDeps {
  source: MetricsSource;
  dataDir: string;
  now: Date;
  git: LocalGit;
  /**
   * Makes the notifier that opens the note issue with the user's own GitHub auth, or null when no token is available.
   * Called only after every file parsed, so a bad export never touches GitHub auth.
   */
  notifier: () => Notifier | null;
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
 * committed, any commit not yet on the upstream is pushed, and the note is printed and opened as a closed issue. A
 * failed pull or push throws a LocalGitError that tells the user what to run. The export files are never copied,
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
  const notifier = d.notifier();

  d.git.pullRebase(d.dataDir);
  let metrics = await loadMetrics(d.dataDir);
  const changed = new Set<string>();
  for (const batch of batches) {
    const merged = mergeBatch(metrics, batch);
    metrics = merged.metrics;
    for (const id of merged.changed) changed.add(id);
  }
  if (changed.size) await saveMetrics(d.dataDir, metrics);
  // Also commits numbers an earlier run saved but could not commit: a re-run then finds no changed posts.
  const leftover = !changed.size && d.git.hasUncommitted(d.dataDir, METRICS_PATH);
  if (changed.size || leftover) {
    const message = `analytics: ingest ${batches.length} export(s)`;
    try {
      d.git.commit(d.dataDir, [METRICS_PATH], message);
    } catch (err) {
      throw new LocalGitError(
        `${METRICS_PATH} saved but not committed (${(err as Error).message.trim().split("\n").slice(-3).join(" ").slice(0, 300)}). ` +
          `Fix the cause (a commit hook?), then run the same ingest again, or run: git -C ${d.dataDir} add -- ${METRICS_PATH} && git -C ${d.dataDir} commit -m "${message}" -- ${METRICS_PATH}`,
      );
    }
  }
  // Also pushes a commit an earlier run could not push: otherwise a re-run with the same export finds no new numbers and never pushes.
  const pushed = d.git.pushPending(d.dataDir);
  if (changed.size) {
    d.out(`Pushed ${METRICS_PATH}: ${changed.size} post(s) with new numbers.`);
  } else {
    d.out(
      leftover
        ? `No new numbers, but ${METRICS_PATH} was saved by an earlier run and not committed; it is committed now.`
        : `No new numbers; ${METRICS_PATH} is unchanged and nothing was committed.`,
    );
    if (pushed) d.out(`Pushed ${pushed} earlier commit(s) that were not on GitHub yet.`);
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
  if (!notifier) {
    d.out("No GitHub token, so the note issue was skipped. The numbers are pushed.");
  } else {
    try {
      await notifier.notify({ ...note, close: true });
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
