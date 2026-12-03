import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseOpenIdeas } from "./ideas.js";
import type { Settings } from "./settings.js";
import { fetchGithubCandidates } from "./sources/github.js";
import { fetchRssCandidates } from "./sources/rss.js";
import type { Candidate } from "./types.js";

export async function collectCandidates(d: {
  settings: Settings;
  dataDir: string;
  now: Date;
  githubToken: string | null;
  fetchFn?: typeof fetch;
}): Promise<{ candidates: Candidate[]; errors: string[]; ideasMd: string }> {
  const { sources } = d.settings;
  const candidates: Candidate[] = [];
  const errors: string[] = [];

  let ideasMd = "";
  try {
    ideasMd = await readFile(join(d.dataDir, sources.ideasFile), "utf8");
  } catch {
    errors.push(`ideas: ${sources.ideasFile} not found`);
  }
  for (const idea of parseOpenIdeas(ideasMd)) {
    candidates.push({ id: `idea:${idea.line}`, kind: "idea", title: idea.text, detail: idea.text, ideaLine: idea.line });
  }

  if (sources.github) {
    if (!d.githubToken) {
      errors.push("github: no token (set GH_READ_TOKEN, or run in GitHub Actions)");
    } else {
      try {
        candidates.push(...(await fetchGithubCandidates(sources.github, { token: d.githubToken, now: d.now, fetchFn: d.fetchFn })));
      } catch (err) {
        errors.push(`github: ${(err as Error).message}`);
      }
    }
  }

  const rss = await fetchRssCandidates(sources.rss, { now: d.now, fetchFn: d.fetchFn });
  candidates.push(...rss.candidates);
  errors.push(...rss.errors.map((e) => `rss: ${e}`));

  return { candidates, errors, ideasMd };
}
