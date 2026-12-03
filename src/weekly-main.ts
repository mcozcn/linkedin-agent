import { appendFile } from "node:fs/promises";
import { createAskJson } from "./claude.js";
import { requireEnv } from "./config.js";
import { plainLine } from "./engage/issue.js";
import { runWeekly } from "./engage/weekly.js";
import { createIssuesClient } from "./github-issues.js";
import { createGithubNotifier } from "./notify.js";

const repo = requireEnv("GITHUB_REPOSITORY");
const token = requireEnv("GITHUB_TOKEN");
const notifier = createGithubNotifier({ token, repo });

try {
  const r = await runWeekly({
    askJson: createAskJson(),
    issues: createIssuesClient({ token, repo }),
    notifier,
    dataDir: requireEnv("DATA_DIR"),
    now: new Date(),
    log: (line) => console.log(line),
  });
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      "## LinkedIn engage: weekly list",
      `Topics: ${r.topics}, articles: ${r.articles}, watchlist: ${r.watchlist}, source errors: ${r.sourceErrors}`,
      `Cleanup: ${r.cleanup.redacted} issue(s) redacted, ${r.cleanup.commentsDeleted} comment(s) deleted, ${r.cleanup.errors.length} error(s)`,
    ];
    await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  }
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`::error::${message}`);
  const runUrl = process.env.GITHUB_RUN_ID ? `\n\nRun: ${process.env.GITHUB_SERVER_URL}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : "";
  await notifier
    .notify({ title: "[linkedin-agent] Weekly engage list failed", body: `${plainLine(message).slice(0, 500)}${runUrl}`, dedupe: true })
    .catch((e) => console.error(`Notification failed: ${(e as Error).message}`));
  process.exitCode = 1;
}
