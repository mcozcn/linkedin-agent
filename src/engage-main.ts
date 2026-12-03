import { appendFile, readFile } from "node:fs/promises";
import { createAskJson } from "./claude.js";
import { requireEnv } from "./config.js";
import { parseIssueEvent } from "./engage/issue.js";
import { runEngage } from "./engage/run.js";
import { createIssuesClient } from "./github-issues.js";

// Only statuses and counts reach the Actions log and step summary: the pasted text and the drafts never do.
try {
  const event = parseIssueEvent(JSON.parse(await readFile(requireEnv("GITHUB_EVENT_PATH"), "utf8")));
  const result = await runEngage({
    askJson: createAskJson(),
    issues: createIssuesClient({ token: requireEnv("GITHUB_TOKEN"), repo: requireEnv("GITHUB_REPOSITORY") }),
    dataDir: requireEnv("DATA_DIR"),
    owner: requireEnv("GITHUB_REPOSITORY_OWNER"),
    issueNumber: event.issueNumber,
    sender: event.sender,
    log: (line) => console.log(line),
  });
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `## LinkedIn engage: ${result.status}\nDrafts posted: ${result.drafts}, dropped: ${result.dropped}\n`);
  }
} catch (err) {
  console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
