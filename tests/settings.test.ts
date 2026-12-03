import { describe, it, expect } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSettings } from "../src/settings.js";

async function dirWith(config: unknown): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "la-settings-"));
  await writeFile(join(dir, "agent.config.json"), JSON.stringify(config));
  return dir;
}

const minimal = {
  timezone: "Europe/Istanbul",
  languageRotation: ["en", "tr", "en"],
  sources: { rss: [] },
  guard: {},
};

describe("loadSettings", () => {
  it("fills defaults", async () => {
    const s = await loadSettings(await dirWith(minimal));
    expect(s.sources.ideasFile).toBe("ideas/inbox.md");
    expect(s.sources.github).toBeUndefined();
    expect(s.guard).toEqual({ forbiddenTerms: [], maxChars: 2200, dedupeDays: 30 });
  });

  it("fills GitHub defaults when GitHub is configured", async () => {
    const s = await loadSettings(await dirWith({ ...minimal, sources: { github: { user: "octo" } } }));
    expect(s.sources.github).toEqual({ user: "octo", repos: ["*"], lookbackDays: 7 });
  });

  it("rejects an unknown time zone", async () => {
    await expect(loadSettings(await dirWith({ ...minimal, timezone: "Mars/Olympus" }))).rejects.toThrow("agent.config.json");
  });

  it("rejects maxChars above LinkedIn's 3000 limit", async () => {
    await expect(loadSettings(await dirWith({ ...minimal, guard: { maxChars: 3500 } }))).rejects.toThrow("maxChars");
  });

  it("rejects an empty language rotation", async () => {
    await expect(loadSettings(await dirWith({ ...minimal, languageRotation: [] }))).rejects.toThrow("languageRotation");
  });

  it("explains a missing file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "la-settings-"));
    await expect(loadSettings(dir)).rejects.toThrow("agent.config.json");
  });
});
