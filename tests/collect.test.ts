import { describe, it, expect, vi } from "vitest";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectCandidates } from "../src/collect.js";
import type { Settings } from "../src/settings.js";

const now = new Date("2026-12-03T06:00:00Z");
const base: Settings = {
  timezone: "Europe/Istanbul",
  languageRotation: ["en"],
  sources: { rss: [], ideasFile: "ideas/inbox.md" },
  guard: { forbiddenTerms: [], maxChars: 2200, dedupeDays: 30 },
};

async function dataDir(ideas?: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "la-collect-"));
  if (ideas !== undefined) {
    await mkdir(join(dir, "ideas"));
    await writeFile(join(dir, "ideas", "inbox.md"), ideas);
  }
  return dir;
}

describe("collectCandidates", () => {
  it("turns open ideas into candidates and returns the raw file", async () => {
    const md = "# Ideas\n- [ ] Tabs vs spaces, settled\n- [x] done\n";
    const r = await collectCandidates({ settings: base, dataDir: await dataDir(md), now, githubToken: null });
    expect(r.candidates).toEqual([{ id: "idea:1", kind: "idea", title: "Tabs vs spaces, settled", detail: "Tabs vs spaces, settled", ideaLine: 1 }]);
    expect(r.ideasMd).toBe(md);
    expect(r.errors).toEqual([]);
  });

  it("reports a missing ideas file and a missing GitHub token without throwing", async () => {
    const settings: Settings = { ...base, sources: { ...base.sources, github: { user: "octo", repos: ["*"], lookbackDays: 7 } } };
    const r = await collectCandidates({ settings, dataDir: await dataDir(), now, githubToken: null });
    expect(r.candidates).toEqual([]);
    expect(r.errors).toEqual(["ideas: ideas/inbox.md not found", "github: no token (set GH_READ_TOKEN, or run in GitHub Actions)"]);
  });

  it("keeps going when GitHub fails and merges RSS results", async () => {
    const settings: Settings = {
      ...base,
      sources: { ...base.sources, github: { user: "octo", repos: ["*"], lookbackDays: 7 }, rss: ["https://ok.test/rss"] },
    };
    const f = vi.fn(async (url: string | URL) => {
      if (String(url).startsWith("https://api.github.com")) return new Response("{}", { status: 500 });
      return new Response(`<rss><channel><item><title>A</title><link>https://ex.com/a</link><pubDate>Wed, 02 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`);
    });
    const r = await collectCandidates({ settings, dataDir: await dataDir("- [ ] idea\n"), now, githubToken: "T", fetchFn: f as any });
    expect(r.candidates.map((c) => c.id)).toEqual(["idea:0", "rss:https://ex.com/a"]);
    expect(r.errors).toEqual(["github: GitHub search/commits failed (500)"]);
  });
});
