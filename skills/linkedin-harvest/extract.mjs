#!/usr/bin/env node
// Prints a condensed view of recent Claude Code sessions for the /linkedin-harvest skill.
// Usage: node .claude/skills/linkedin-harvest/extract.mjs [--days 7]
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_BLOCK = 400;
const MAX_SESSION = 6000;

/** @param {string} jsonl */
export function condenseSession(jsonl) {
  /** @type {string[]} */
  const out = [];
  let cwd = "";
  for (const line of jsonl.split("\n")) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!cwd && typeof entry.cwd === "string") cwd = entry.cwd;
    if (entry.type !== "user" && entry.type !== "assistant") continue;
    const content = entry.message?.content;
    /** @type {string[]} */
    const texts =
      typeof content === "string"
        ? [content]
        : Array.isArray(content)
          ? content.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text)
          : [];
    for (const t of texts) {
      const clean = t.replace(/\s+/g, " ").trim();
      if (!clean || clean.startsWith("<")) continue;
      out.push(`${entry.type === "user" ? "USER" : "CLAUDE"}: ${clean.slice(0, MAX_BLOCK)}`);
    }
  }
  return { cwd, text: out.join("\n").slice(0, MAX_SESSION) };
}

async function main() {
  const i = process.argv.indexOf("--days");
  const days = i >= 0 ? Number(process.argv[i + 1]) || 7 : 7;
  const root = join(homedir(), ".claude", "projects");
  const cutoff = Date.now() - days * 86_400_000;
  for (const project of await readdir(root).catch(() => [])) {
    const dir = join(root, project);
    for (const file of await readdir(dir).catch(() => [])) {
      if (!file.endsWith(".jsonl")) continue;
      const path = join(dir, file);
      const s = await stat(path);
      if (s.mtimeMs < cutoff) continue;
      const { cwd, text } = condenseSession(await readFile(path, "utf8"));
      if (!text) continue;
      console.log(`\n=== ${cwd || project} (${new Date(s.mtimeMs).toISOString().slice(0, 10)}) ===\n${text}`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
