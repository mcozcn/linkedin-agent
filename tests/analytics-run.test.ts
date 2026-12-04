import { describe, it, expect, vi } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseExport } from "../src/analytics/export.js";
import { isFirstWeekOfMonth, runIngest, runReport, type IngestDeps } from "../src/analytics/run.js";
import type { MetricsSource } from "../src/analytics/source.js";
import { METRICS_PATH } from "../src/analytics/store.js";
import type { Notification } from "../src/notify.js";
import { buildXlsx } from "./helpers/xlsx.js";
import { trExport } from "./helpers/export-fixture.js";

const FILE = "AggregateAnalytics_Jane_Doe_2025-12-05_2026-12-04.xlsx";
const NOW = new Date("2026-12-07T06:00:00Z"); // Monday 09:00 Istanbul, the first Monday of December

async function makeDataDir() {
  const dir = await mkdtemp(join(tmpdir(), "la-run-"));
  await writeFile(join(dir, "agent.config.json"), JSON.stringify({ timezone: "Europe/Istanbul", languageRotation: ["en"], sources: {}, guard: {} }));
  await mkdir(join(dir, "posts"));
  // The agent published the first post of the fixture; the second one is the user's own.
  await writeFile(
    join(dir, "posts", "2026-11-02.json"),
    JSON.stringify({
      date: "2026-11-02",
      status: "published",
      language: "en",
      topicSummary: "Why mocks lie",
      candidate: { id: "idea:1", kind: "idea", title: "t" },
      text: "x",
      reviewAttempts: 1,
      urn: "urn:li:share:7000000000000000001",
      url: "https://www.linkedin.com/feed/update/urn:li:share:7000000000000000001/",
    }),
  );
  return dir;
}

/** A source of in-memory synthetic workbooks: no export file exists anywhere. */
function fakeSource(files: Record<string, Uint8Array>): MetricsSource {
  return {
    pending: async (today) => Object.entries(files).map(([label, data]) => ({ label, load: async () => parseExport(data, label, today) })),
  };
}

async function deps(dataDir: string, files: Record<string, Uint8Array>, over: Partial<IngestDeps> = {}) {
  const notes: Notification[] = [];
  const out: string[] = [];
  const calls: string[] = [];
  const d = {
    source: fakeSource(files),
    dataDir,
    now: NOW,
    git: {
      pullRebase: vi.fn((_cwd: string) => void calls.push("pull")),
      commitAndPush: vi.fn((_cwd: string, _paths: string[], _message: string) => void calls.push("commit")),
    },
    notifier: { notify: vi.fn(async (n: Notification) => void notes.push(n)) },
    out: (line: string) => void out.push(line),
    ...over,
  } satisfies IngestDeps;
  return { d, notes, out, calls };
}

const broken = () => buildXlsx([{ name: "EN SON GÖNDERİLER", rows: [["Gönderi URL’si", "Gönderi Yayınlanma Tarihi"]] }]);

describe("runIngest", () => {
  it("pulls, merges, commits only metrics.json, prints the note and opens it as a closed issue", async () => {
    const dir = await makeDataDir();
    const { d, notes, out, calls } = await deps(dir, { [FILE]: trExport() });
    expect(await runIngest(d)).toEqual({ status: "done", read: 1, changed: 2, failures: [], issue: "opened" });

    const metrics = JSON.parse(await readFile(join(dir, METRICS_PATH), "utf8"));
    expect(metrics.posts.map((p: any) => [p.postId, p.measurements[0].measuredOn])).toEqual([
      ["7000000000000000001", "2026-12-04"],
      ["7000000000000000002", "2026-12-04"],
    ]);
    expect(calls).toEqual(["pull", "commit"]);
    expect(d.git.commitAndPush).toHaveBeenCalledWith(dir, [METRICS_PATH], "analytics: ingest 1 export(s)");
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: "[linkedin-agent] Analytics: export read (2026-12-04)", close: true });
    expect(notes[0].body).toContain("| Why mocks lie | 2026-11-02 | 1240 | 3.0% |");
    expect(notes[0].body).toContain("Posts not by the agent with new numbers: 1.");
    expect(out.join("\n")).toContain(notes[0].body);
    expect(out[0]).toBe("Pushed analytics/metrics.json: 2 post(s) with new numbers.");
  });

  it("counts nothing twice and commits nothing when the same export is read again", async () => {
    const dir = await makeDataDir();
    await runIngest((await deps(dir, { [FILE]: trExport() })).d);
    const before = await readFile(join(dir, METRICS_PATH), "utf8");
    const { d, notes, calls } = await deps(dir, { [FILE]: trExport() });
    expect((await runIngest(d)).changed).toBe(0);
    expect(await readFile(join(dir, METRICS_PATH), "utf8")).toBe(before);
    expect(calls).toEqual(["pull"]);
    expect(notes[0].body).toContain("No new numbers: this export was already read.");
  });

  it("on a parse failure names the missing columns and changes nothing: no pull, no metrics, no commit, no issue", async () => {
    const dir = await makeDataDir();
    const { d, notes, calls } = await deps(dir, { [FILE]: trExport(), "broken.xlsx": broken() });
    const r = await runIngest(d);
    expect(r).toMatchObject({ status: "failed", read: 0, changed: 0, issue: "none" });
    expect(r.failures).toEqual([{ label: "broken.xlsx", message: expect.stringContaining("Missing: Impressions (Gösterim sayısı)") }]);
    await expect(readFile(join(dir, METRICS_PATH), "utf8")).rejects.toThrow();
    expect(calls).toEqual([]);
    expect(notes).toEqual([]);
  });

  it("prints the note and skips the issue when there is no GitHub token", async () => {
    const dir = await makeDataDir();
    const { d, out } = await deps(dir, { [FILE]: trExport() }, { notifier: null });
    expect(await runIngest(d)).toMatchObject({ status: "done", issue: "skipped" });
    expect(out.join("\n")).toContain("[linkedin-agent] Analytics: export read (2026-12-04)");
    expect(out.at(-1)).toBe("No GitHub token, so the note issue was skipped. The numbers are pushed.");
  });

  it("does not fail the ingest when the issue cannot be opened", async () => {
    const dir = await makeDataDir();
    const notifier = { notify: vi.fn(async () => { throw new Error("401"); }) };
    const { d, out } = await deps(dir, { [FILE]: trExport() }, { notifier });
    expect(await runIngest(d)).toMatchObject({ status: "done", issue: "failed" });
    expect(out.at(-1)).toBe("The note issue could not be opened (401). The numbers are pushed.");
  });
});

describe("runReport", () => {
  const reportDeps = async (now: Date, anyDay: boolean) => {
    const dir = await makeDataDir();
    const notes: Notification[] = [];
    return {
      notes,
      d: {
        askJson: vi.fn(async () => ({ learnings: [] })) as any,
        notifier: { notify: vi.fn(async (n: Notification) => void notes.push(n)) },
        dataDir: dir,
        now,
        anyDay,
        log: vi.fn((_line: string) => {}),
      },
    };
  };

  it("knows the first week of a month", () => {
    expect(isFirstWeekOfMonth("2026-12-07")).toBe(true);
    expect(isFirstWeekOfMonth("2026-12-08")).toBe(false);
  });

  it("opens the report for the previous month on the first Monday", async () => {
    const { d, notes } = await reportDeps(NOW, false);
    expect(await runReport(d)).toEqual({ status: "opened", sufficient: false, learnings: 0 });
    expect(notes[0]).toMatchObject({ title: "[linkedin-agent] Analytics: monthly report 2026-11", dedupe: true });
    expect(notes[0].body).toContain("Öneri için veri yetersiz");
  });

  it("skips a scheduled run after the first week, but not a manual one", async () => {
    const later = new Date("2026-12-14T06:00:00Z");
    const scheduled = await reportDeps(later, false);
    expect((await runReport(scheduled.d)).status).toBe("skipped");
    expect(scheduled.notes).toEqual([]);
    const manual = await reportDeps(later, true);
    expect((await runReport(manual.d)).status).toBe("opened");
  });
});
