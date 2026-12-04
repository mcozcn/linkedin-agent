import { afterEach, describe, it, expect, vi } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runPipeline, type PipelineDeps } from "../src/pipeline.js";

const NOW = new Date("2026-12-03T06:00:00Z"); // Thursday 09:00 Istanbul
const TODAY = "2026-12-03";
const config = {
  timezone: "Europe/Istanbul",
  languageRotation: ["en", "tr", "en"],
  sources: { rss: [] },
  guard: { forbiddenTerms: ["Acme"], maxChars: 2200, dedupeDays: 30 },
};

async function makeDataDir(over: { styleGuide?: string; ideas?: string; posts?: Record<string, unknown>[] } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "la-pipe-"));
  await writeFile(join(dir, "agent.config.json"), JSON.stringify(config));
  await mkdir(join(dir, "voice"));
  await writeFile(join(dir, "voice", "style-guide.md"), over.styleGuide ?? "# Style\nShort sentences.");
  await mkdir(join(dir, "ideas"));
  await writeFile(join(dir, "ideas", "inbox.md"), over.ideas ?? "# Ideas\n- [ ] Why I stopped mocking the DB\n");
  await mkdir(join(dir, "posts"));
  for (const p of over.posts ?? []) await writeFile(join(dir, "posts", `${p.date}.json`), JSON.stringify(p));
  return dir;
}

const published = (date: string) => ({
  date, status: "published", language: "en", topicSummary: `t ${date}`,
  candidate: { id: "idea:9", kind: "idea", title: "x" }, text: "x", reviewAttempts: 1, urn: "u", url: "l",
});

function fakeAsk(reviews: { pass: boolean; reasons: string[] }[] = [{ pass: true, reasons: [] }]) {
  return vi.fn(async ({ schema }: any) => {
    const keys = Object.keys(schema.shape);
    if (keys.includes("candidateId")) return { candidateId: "idea:1", angle: "A", topicSummary: "DB mocks", topicTags: ["testing"] };
    if (keys.includes("text")) return { text: "Mocks lied to me.", topicSummary: "DB mocks" };
    return reviews.shift() ?? { pass: true, reasons: [] };
  });
}

async function deps(over: Partial<PipelineDeps> = {}, data?: Parameters<typeof makeDataDir>[0]) {
  const dataDir = await makeDataDir(data);
  const d: PipelineDeps = {
    askJson: fakeAsk() as any,
    dataDir,
    now: NOW,
    dryRun: false,
    tokenExpiresAt: "2027-01-30T00:00:00Z",
    githubToken: null,
    linkedin: { publish: vi.fn(async () => ({ urn: "urn:li:share:1", url: "https://li/1" })) },
    notifier: { notify: vi.fn(async () => {}) },
    git: { commitAndPush: vi.fn(() => "sha") },
    ...over,
  };
  return d;
}

const readJson = async (dir: string, rel: string) => JSON.parse(await readFile(join(dir, rel), "utf8"));

const silenceWarnings = () => vi.spyOn(console, "warn").mockImplementation(() => {});

describe("runPipeline", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("publishes, records, marks the idea done and notifies", async () => {
    const d = await deps();
    const r = await runPipeline(d);
    expect(r).toMatchObject({ status: "published", date: TODAY, language: "en", url: "https://li/1" });
    expect(d.linkedin!.publish).toHaveBeenCalledWith("Mocks lied to me.");

    const commits = (d.git.commitAndPush as any).mock.calls;
    expect(commits[0]).toEqual([d.dataDir, ["posts/2026-12-03.json"], "post: 2026-12-03 publishing"]);
    expect(commits[1]).toEqual([d.dataDir, ["posts/2026-12-03.json", "ideas/inbox.md"], "post: 2026-12-03 published"]);

    expect(await readJson(d.dataDir, "posts/2026-12-03.json")).toMatchObject({ status: "published", urn: "urn:li:share:1", url: "https://li/1", reviewAttempts: 1, topicTags: ["testing"] });
    expect(await readFile(join(d.dataDir, "ideas/inbox.md"), "utf8")).toContain("- [x] Why I stopped mocking the DB");
  });

  it("publishes and leaves topicTags off the record when no usable tag comes back", async () => {
    const base = fakeAsk();
    const askJson = vi.fn(async (a: any) => {
      const r = await base(a);
      return "candidateId" in r ? { ...r, topicTags: [42, "***"] } : r;
    });
    const d = await deps({ askJson: askJson as any });
    expect(await runPipeline(d)).toMatchObject({ status: "published" });
    expect(await readJson(d.dataDir, "posts/2026-12-03.json")).not.toHaveProperty("topicTags");
    expect(d.notifier.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "[linkedin-agent] 2026-12-03: published (en)", close: true }));
  });

  it("uses the next language in this week's rotation", async () => {
    const d = await deps({}, { posts: [published("2026-12-01")] });
    expect((await runPipeline(d)).language).toBe("tr");
  });

  it("does nothing when today is already published", async () => {
    const d = await deps({}, { posts: [published(TODAY)] });
    expect((await runPipeline(d)).status).toBe("already_posted");
    expect(d.askJson).not.toHaveBeenCalled();
  });

  it("blocks and asks for a manual check when a record is stuck in publishing", async () => {
    const d = await deps({}, { posts: [{ ...published(TODAY), status: "publishing" }] });
    expect((await runPipeline(d)).status).toBe("blocked");
    expect(d.notifier.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "[linkedin-agent] 2026-12-03: publish outcome unknown", dedupe: true }));
    expect(d.linkedin!.publish).not.toHaveBeenCalled();
  });

  it("blocks on a record stuck in publishing from an earlier day, before any other check", async () => {
    const stuck = { ...published("2026-12-02"), status: "publishing" };
    const d = await deps({}, { posts: [stuck], styleGuide: "<!-- linkedin-voice:pending -->" });
    expect(await runPipeline(d)).toMatchObject({ status: "blocked", detail: "record stuck in publishing" });
    expect(d.notifier.notify).toHaveBeenCalledTimes(1);
    expect(d.notifier.notify).toHaveBeenCalledWith(expect.objectContaining({
      title: "[linkedin-agent] 2026-12-02: publish outcome unknown",
      body: expect.stringContaining("posts/2026-12-02.json"),
      dedupe: true,
    }));
    expect(d.askJson).not.toHaveBeenCalled();
    expect(d.linkedin!.publish).not.toHaveBeenCalled();
  });

  it("blocks until the style guide exists", async () => {
    const d = await deps({}, { styleGuide: "<!-- linkedin-voice:pending -->\nRun /linkedin-voice" });
    expect((await runPipeline(d)).status).toBe("blocked");
    expect(d.askJson).not.toHaveBeenCalled();
  });

  it("blocks on an expired token and warns once on an expiring one", async () => {
    const expired = await deps({ tokenExpiresAt: "2026-12-01T00:00:00Z" });
    expect((await runPipeline(expired)).status).toBe("blocked");

    const expiring = await deps({ tokenExpiresAt: "2026-12-08T00:00:00Z" });
    expect((await runPipeline(expiring)).status).toBe("published");
    expect(expiring.notifier.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "[linkedin-agent] LinkedIn token expires on 2026-12-08", dedupe: true }));
  });

  it("still publishes when the expiring-token warning cannot be sent", async () => {
    const warn = silenceWarnings();
    const notify = vi.fn(async (n: { title: string }) => {
      if (n.title.includes("expires on")) throw new Error("403");
    });
    const d = await deps({ tokenExpiresAt: "2026-12-08T00:00:00Z", notifier: { notify } });
    expect((await runPipeline(d)).status).toBe("published");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^::warning::.*403/));
  });

  it("skips the day when the draft is rejected twice", async () => {
    const reject = { pass: false, reasons: ["cliché opener"] };
    const d = await deps({ askJson: fakeAsk([reject, reject]) as any });
    const r = await runPipeline(d);
    expect(r.status).toBe("rejected");
    expect(d.linkedin!.publish).not.toHaveBeenCalled();
    expect(d.git.commitAndPush).not.toHaveBeenCalled();
    expect(d.notifier.notify).toHaveBeenCalledWith(expect.objectContaining({ title: "[linkedin-agent] 2026-12-03: draft rejected, skipped" }));
  });

  it("reports when there is no material", async () => {
    const d = await deps({}, { ideas: "# Ideas\n" });
    expect((await runPipeline(d)).status).toBe("no_candidates");
  });

  it("dry run writes nothing, publishes nothing and notifies nobody", async () => {
    const d = await deps({ dryRun: true, linkedin: null });
    const r = await runPipeline(d);
    expect(r).toMatchObject({ status: "dry_run", text: "Mocks lied to me." });
    expect(d.git.commitAndPush).not.toHaveBeenCalled();
    expect(d.notifier.notify).not.toHaveBeenCalled();
    await expect(readFile(join(d.dataDir, "posts/2026-12-03.json"))).rejects.toThrow();
  });

  it("leaves the record in publishing when the publish call fails", async () => {
    const d = await deps({ linkedin: { publish: vi.fn(async () => { throw new Error("LinkedIn publish failed (500)"); }) } });
    await expect(runPipeline(d)).rejects.toThrow(/publishing.*500/s);
    expect((await readJson(d.dataDir, "posts/2026-12-03.json")).status).toBe("publishing");
  });

  it("commits the publishing record before calling LinkedIn", async () => {
    const d = await deps();
    await runPipeline(d);
    const firstCommit = (d.git.commitAndPush as any).mock.invocationCallOrder[0];
    const publish = (d.linkedin!.publish as any).mock.invocationCallOrder[0];
    expect(firstCommit).toBeLessThan(publish);
  });

  it("never publishes when the publishing record cannot be pushed", async () => {
    const d = await deps({ git: { commitAndPush: vi.fn(() => { throw new Error("push rejected"); }) } });
    await expect(runPipeline(d)).rejects.toThrow("push rejected");
    expect(d.linkedin!.publish).not.toHaveBeenCalled();
  });

  it("ticks the idea by its text in the inbox as it is on disk after the first push", async () => {
    let calls = 0;
    const d = await deps();
    const ideas = join(d.dataDir, "ideas/inbox.md");
    const commitAndPush = vi.fn((_cwd: string, _paths: string[], _message: string) => {
      // Simulates `pull --rebase` bringing in an idea added from another machine.
      if (calls++ === 0) writeFileSync(ideas, `- [ ] Brand new idea\n${readFileSync(ideas, "utf8")}`);
      return "sha";
    });
    d.git = { commitAndPush };
    expect((await runPipeline(d)).status).toBe("published");
    expect(await readFile(ideas, "utf8")).toBe("- [ ] Brand new idea\n# Ideas\n- [x] Why I stopped mocking the DB\n");
    expect(commitAndPush.mock.calls[1][1]).toEqual(["posts/2026-12-03.json", "ideas/inbox.md"]);
  });

  it("still records the post when its idea is no longer open", async () => {
    const warn = silenceWarnings();
    let calls = 0;
    const d = await deps();
    const ideas = join(d.dataDir, "ideas/inbox.md");
    const commitAndPush = vi.fn((_cwd: string, _paths: string[], _message: string) => {
      if (calls++ === 0) writeFileSync(ideas, "# Ideas\n- [x] Why I stopped mocking the DB\n");
      return "sha";
    });
    d.git = { commitAndPush };
    expect((await runPipeline(d)).status).toBe("published");
    expect(commitAndPush.mock.calls[1]).toEqual([d.dataDir, ["posts/2026-12-03.json"], "post: 2026-12-03 published"]);
    expect(await readFile(ideas, "utf8")).toBe("# Ideas\n- [x] Why I stopped mocking the DB\n");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^::warning::/));
  });

  it("does not fail the run when the final notification fails", async () => {
    silenceWarnings();
    const d = await deps({ notifier: { notify: vi.fn(async () => { throw new Error("403"); }) } });
    expect((await runPipeline(d)).status).toBe("published");
  });

  it("gives the selector a performance hint from analytics/metrics.json", async () => {
    const tagged = (date: string, id: string, tag: string) => ({ ...published(date), urn: `urn:li:share:${id}`, topicTags: [tag] });
    const posts = [
      tagged("2026-11-02", "7000000000000000001", "testing"),
      tagged("2026-11-03", "7000000000000000002", "testing"),
      tagged("2026-11-04", "7000000000000000003", "testing"),
      tagged("2026-11-09", "7000000000000000004", "career"),
      tagged("2026-11-10", "7000000000000000005", "career"),
      tagged("2026-11-11", "7000000000000000006", "career"),
    ];
    const metric = (p: (typeof posts)[number], reactions: number) => ({
      postId: p.urn.split(":").pop(),
      url: "https://www.linkedin.com/posts/x",
      publishedOn: p.date,
      measurements: [{ measuredOn: "2026-12-01", impressions: 1000, reactions, comments: 0, reposts: 0 }],
    });
    const d = await deps({}, { posts });
    await mkdir(join(d.dataDir, "analytics"));
    await writeFile(
      join(d.dataDir, "analytics", "metrics.json"),
      JSON.stringify({ version: 1, posts: posts.map((p, i) => metric(p, i < 3 ? 100 : 20)) }),
    );
    await runPipeline(d);
    const selectCall = (d.askJson as any).mock.calls.find((c: any) => "candidateId" in c[0].schema.shape)[0];
    expect(selectCall.user).toContain('- Topic tag "testing": +67% engagement rate against the 8-week average (3 posts).');
    expect(selectCall.user).toContain('- Topic tag "career": -67% engagement rate against the 8-week average (3 posts).');
    expect(selectCall.user).toContain("KNOWN TAGS: career, testing");
  });

  it("still posts without a hint when analytics/metrics.json is unreadable", async () => {
    const warn = silenceWarnings();
    const d = await deps();
    await mkdir(join(d.dataDir, "analytics"));
    await writeFile(join(d.dataDir, "analytics", "metrics.json"), "{ not json");
    expect((await runPipeline(d)).status).toBe("published");
    const selectCall = (d.askJson as any).mock.calls.find((c: any) => "candidateId" in c[0].schema.shape)[0];
    expect(selectCall.user).not.toContain("PERFORMANCE HINT");
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^::warning::Analytics hint skipped/));
  });
});
