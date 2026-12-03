import { describe, it, expect } from "vitest";
import { mkdtemp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initDataRepo } from "../src/init.js";
import { SettingsSchema } from "../src/settings.js";
import { PENDING_MARKER } from "../src/pipeline.js";

const engineRoot = process.cwd();

describe("initDataRepo", () => {
  it("copies the template and all skills into an empty folder (a bare .git is fine)", async () => {
    const target = await mkdtemp(join(tmpdir(), "la-init-"));
    await mkdir(join(target, ".git"));
    await initDataRepo(engineRoot, target);
    for (const rel of [
      "agent.config.json",
      ".github/workflows/post.yml",
      "ideas/inbox.md",
      "posts/.gitkeep",
      ".gitignore",
      ".claude/skills/linkedin-voice/SKILL.md",
      ".claude/skills/linkedin-harvest/SKILL.md",
      ".claude/skills/linkedin-harvest/extract.mjs",
      ".claude/skills/linkedin-profile/SKILL.md",
    ]) {
      await expect(stat(join(target, rel)), rel).resolves.toBeTruthy();
    }
    expect(await readFile(join(target, "voice/style-guide.md"), "utf8")).toContain(PENDING_MARKER);
    expect((await readFile(join(target, ".gitignore"), "utf8")).split(/\r?\n/)).toContain("profile/input/");
  });

  it("ships a config that passes validation", async () => {
    const raw = JSON.parse(await readFile(join(engineRoot, "template", "agent.config.json"), "utf8"));
    expect(SettingsSchema.safeParse(raw).success).toBe(true);
  });

  it("refuses a folder that already has files", async () => {
    const target = await mkdtemp(join(tmpdir(), "la-init-"));
    await writeFile(join(target, "README.md"), "x");
    await expect(initDataRepo(engineRoot, target)).rejects.toThrow("not empty");
  });
});
