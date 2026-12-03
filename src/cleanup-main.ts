import { appendFile } from "node:fs/promises";
import { requireEnv } from "./config.js";
import { runCleanup } from "./engage/weekly.js";
import { createIssuesClient } from "./github-issues.js";

// Only counts reach the Actions log and step summary: issue text never does.
try {
  const r = await runCleanup({
    issues: createIssuesClient({ token: requireEnv("GITHUB_TOKEN"), repo: requireEnv("GITHUB_REPOSITORY") }),
    now: new Date(),
    log: (line) => console.log(line),
  });
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(
      process.env.GITHUB_STEP_SUMMARY,
      `## LinkedIn engage: cleanup\nRedacted: ${r.redacted}, comments deleted: ${r.commentsDeleted}, errors: ${r.errors.length}\n`,
    );
  }
  if (r.errors.length) {
    console.error(`::error::${r.errors.length} engage issue(s) could not be redacted; the next run retries them.`);
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`::error::${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
