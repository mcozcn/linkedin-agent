import { appendFile } from "node:fs/promises";
import { runReport } from "./analytics/run.js";
import { createAskJson } from "./claude.js";
import { requireEnv } from "./config.js";
import { plainLine } from "./engage/issue.js";
import { createGithubNotifier } from "./notify.js";

const repo = requireEnv("GITHUB_REPOSITORY");
const notifier = createGithubNotifier({ token: requireEnv("GITHUB_TOKEN"), repo });

try {
  const r = await runReport({
    askJson: createAskJson(),
    notifier,
    dataDir: requireEnv("DATA_DIR"),
    now: new Date(),
    anyDay: process.env.REPORT_ANY_DAY === "true",
    log: (line) => console.log(line),
  });
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `## LinkedIn analytics: report ${r.status}\nEnough data: ${r.sufficient}, learnings: ${r.learnings}\n`);
  }
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`::error::${message}`);
  const runUrl = process.env.GITHUB_RUN_ID ? `\n\nRun: ${process.env.GITHUB_SERVER_URL}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : "";
  await notifier
    .notify({ title: "[linkedin-agent] Analytics report failed", body: `${plainLine(message).slice(0, 500)}${runUrl}`, dedupe: true })
    .catch((e) => console.error(`Notification failed: ${(e as Error).message}`));
  process.exitCode = 1;
}
