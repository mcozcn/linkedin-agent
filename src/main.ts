import { appendFile } from "node:fs/promises";
import { createAskJson } from "./claude.js";
import { isDryRun, requireEnv } from "./config.js";
import { commitAndPush } from "./git.js";
import { createLinkedInClient } from "./linkedin.js";
import { createConsoleNotifier, createGithubNotifier } from "./notify.js";
import { runPipeline, type PipelineResult } from "./pipeline.js";

function summary(r: PipelineResult): string {
  const lines = [`## LinkedIn agent: ${r.status} (${r.date})`];
  if (r.language) lines.push(`Language: ${r.language}`);
  if (r.url) lines.push(`Post: ${r.url}`);
  if (r.detail) lines.push(`Detail: ${r.detail}`);
  if (r.text) lines.push("", "```text", r.text, "```");
  if (r.sourceErrors.length) lines.push("", "Source errors:", ...r.sourceErrors.map((e) => `- ${e}`));
  return lines.join("\n") + "\n";
}

const dryRun = isDryRun();
const repo = requireEnv("GITHUB_REPOSITORY");
const notifier = dryRun ? createConsoleNotifier() : createGithubNotifier({ token: requireEnv("GITHUB_TOKEN"), repo });

try {
  const result = await runPipeline({
    askJson: createAskJson(),
    dataDir: requireEnv("DATA_DIR"),
    now: new Date(),
    dryRun,
    tokenExpiresAt: requireEnv("LINKEDIN_TOKEN_EXPIRES_AT"),
    // GH_READ_TOKEN adds private repos; without it the Actions token still finds public commits and PRs.
    githubToken: process.env.GH_READ_TOKEN || process.env.GITHUB_TOKEN || null,
    linkedin: dryRun ? null : createLinkedInClient({ token: requireEnv("LINKEDIN_ACCESS_TOKEN"), personUrn: requireEnv("LINKEDIN_PERSON_URN") }),
    notifier,
    git: { commitAndPush },
  });
  console.log(JSON.stringify(result, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary(result));
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`::error::${message}`);
  const runUrl = process.env.GITHUB_RUN_ID ? `\n\nRun: ${process.env.GITHUB_SERVER_URL}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : "";
  await notifier.notify({ title: "[linkedin-agent] Run failed", body: `${message}${runUrl}` }).catch((e) => console.error(`Notification failed: ${(e as Error).message}`));
  process.exitCode = 1;
}
