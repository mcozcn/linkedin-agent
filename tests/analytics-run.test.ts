import { describe, it, expect, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseExport } from "../src/analytics/export.js";
import { createLocalGit, LocalGitError } from "../src/analytics/local.js";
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
      commit: vi.fn((_cwd: string, _paths: string[], _message: string) => void calls.push("commit")),
      hasUncommitted: vi.fn((_cwd: string, _path: string) => false),
      pushPending: vi.fn((_cwd: string) => (calls.push("push"), 0)),
    },
    notifier: vi.fn(() => ({ notify: vi.fn(async (n: Notification) => void notes.push(n)) })),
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
    expect(calls).toEqual(["pull", "commit", "push"]);
    expect(d.git.commit).toHaveBeenCalledWith(dir, [METRICS_PATH], "analytics: ingest 1 export(s)");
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
    expect(calls).toEqual(["pull", "push"]);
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
    expect(d.notifier).not.toHaveBeenCalled();
  });

  it("prints the note and skips the issue when there is no GitHub token", async () => {
    const dir = await makeDataDir();
    const { d, out } = await deps(dir, { [FILE]: trExport() }, { notifier: () => null });
    expect(await runIngest(d)).toMatchObject({ status: "done", issue: "skipped" });
    expect(out.join("\n")).toContain("[linkedin-agent] Analytics: export read (2026-12-04)");
    expect(out.at(-1)).toBe("No GitHub token, so the note issue was skipped. The numbers are pushed.");
  });

  it("does not fail the ingest when the issue cannot be opened", async () => {
    const dir = await makeDataDir();
    const notifier = { notify: vi.fn(async () => { throw new Error("401"); }) };
    const { d, out } = await deps(dir, { [FILE]: trExport() }, { notifier: () => notifier });
    expect(await runIngest(d)).toMatchObject({ status: "done", issue: "failed" });
    expect(out.at(-1)).toBe("The note issue could not be opened (401). The numbers are pushed.");
  });
});

describe("runIngest with real git repos", () => {
  const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const identity = (dir: string) => {
    // Test-only identity: CI runners have none, and the code under test must not set one.
    run(dir, "config", "user.name", "t");
    run(dir, "config", "user.email", "t@example.com");
  };

  /** A data repo checked out from a bare remote whose pushes can be refused with a pre-receive hook. */
  async function gitDataRepo() {
    const remote = await mkdtemp(join(tmpdir(), "la-run-remote-"));
    run(remote, "init", "--bare", "-b", "main");
    const dir = await makeDataDir();
    run(dir, "init", "-b", "main");
    identity(dir);
    run(dir, "remote", "add", "origin", remote);
    run(dir, "add", ".");
    run(dir, "commit", "-m", "init");
    run(dir, "push", "-u", "origin", "main");
    const hook = join(remote, "hooks", "pre-receive");
    return {
      dir,
      remote,
      refusePushes: async () => {
        await writeFile(hook, "#!/bin/sh\necho refused >&2\nexit 1\n");
        await chmod(hook, 0o755);
      },
      allowPushes: () => rm(hook),
    };
  }

  const realDeps = (dir: string, out: string[]): IngestDeps => ({
    source: fakeSource({ [FILE]: trExport() }),
    dataDir: dir,
    now: NOW,
    git: createLocalGit(),
    notifier: () => null,
    out: (line) => void out.push(line),
  });

  it("keeps a commit whose push failed and pushes it on the next run with the same export", async () => {
    const repo = await gitDataRepo();
    await repo.refusePushes();
    const first = runIngest(realDeps(repo.dir, []));
    await expect(first).rejects.toThrow(LocalGitError);
    await expect(first).rejects.toThrow(`analytics/metrics.json is committed locally; run: git -C ${repo.dir} push`);
    expect(run(repo.remote, "log", "-1", "--format=%s", "main")).toBe("init");
    expect(run(repo.dir, "log", "-1", "--format=%s")).toBe("analytics: ingest 1 export(s)");

    await repo.allowPushes();
    const out: string[] = [];
    expect(await runIngest(realDeps(repo.dir, out))).toMatchObject({ status: "done", changed: 0 });
    expect(out.slice(0, 2)).toEqual([
      "No new numbers; analytics/metrics.json is unchanged and nothing was committed.",
      "Pushed 1 earlier commit(s) that were not on GitHub yet.",
    ]);
    expect(run(repo.remote, "log", "-1", "--format=%s", "main")).toBe("analytics: ingest 1 export(s)");
    expect(run(repo.dir, "rev-list", "--count", "@{u}..HEAD")).toBe("0");
  });

  it("when the commit fails after metrics.json was saved, says so; a re-run commits and pushes it", async () => {
    const repo = await gitDataRepo();
    const marker = join(repo.dir, ".git", "failed-once");
    const hook = join(repo.dir, ".git", "hooks", "pre-commit");
    await writeFile(hook, `#!/bin/sh\nif [ ! -e "${marker}" ]; then touch "${marker}"; echo hook says no >&2; exit 1; fi\n`);
    await chmod(hook, 0o755);

    const first = runIngest(realDeps(repo.dir, []));
    await expect(first).rejects.toThrow(LocalGitError);
    await expect(first).rejects.toThrow(`analytics/metrics.json saved but not committed`);
    await expect(first).rejects.toThrow(`git -C ${repo.dir} commit -m "analytics: ingest 1 export(s)" -- analytics/metrics.json`);
    expect(run(repo.dir, "log", "-1", "--format=%s")).toBe("init");
    expect(run(repo.dir, "status", "--porcelain", "--", METRICS_PATH)).not.toBe("");

    const out: string[] = [];
    expect(await runIngest(realDeps(repo.dir, out))).toMatchObject({ status: "done", changed: 0 });
    expect(out[0]).toContain("was saved by an earlier run and not committed; it is committed now");
    expect(run(repo.dir, "log", "-1", "--format=%s")).toBe("analytics: ingest 1 export(s)");
    expect(run(repo.remote, "log", "-1", "--format=%s", "main")).toBe("analytics: ingest 1 export(s)");
    expect(run(repo.dir, "status", "--porcelain", "--", METRICS_PATH)).toBe("");
  });

  it("stops with recovery steps when the pull hits a conflict on metrics.json", async () => {
    const repo = await gitDataRepo();
    await repo.refusePushes();
    await expect(runIngest(realDeps(repo.dir, []))).rejects.toThrow(LocalGitError);
    await repo.allowPushes();

    // Meanwhile another checkout pushed a different metrics.json.
    const other = await mkdtemp(join(tmpdir(), "la-run-other-"));
    run(other, "clone", repo.remote, ".");
    identity(other);
    await mkdir(join(other, "analytics"), { recursive: true });
    await writeFile(join(other, METRICS_PATH), '{"posts":"conflict"}\n');
    run(other, "add", METRICS_PATH);
    run(other, "commit", "-m", "elsewhere");
    run(other, "push");

    let message = "";
    try {
      await runIngest(realDeps(repo.dir, []));
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(LocalGitError);
      message = (err as Error).message;
    }
    expect(message).toContain("git pull --rebase stopped on a conflict");
    expect(message).toContain(`git -C ${repo.dir} rebase --abort`);
    expect(message).toContain(`git -C ${repo.dir} stash list`);
    expect(existsSync(join(repo.dir, ".git", "rebase-merge")) || existsSync(join(repo.dir, ".git", "rebase-apply"))).toBe(true);
    // The steps it prints work.
    run(repo.dir, "rebase", "--abort");
    expect(run(repo.dir, "log", "-1", "--format=%s")).toBe("analytics: ingest 1 export(s)");
    expect(run(repo.remote, "log", "-1", "--format=%s", "main")).toBe("elsewhere");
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
