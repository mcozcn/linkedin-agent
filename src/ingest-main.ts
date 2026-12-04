import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createExportSource } from "./analytics/export.js";
import { createLocalGit, execFile, githubAuth, resolveDataDir } from "./analytics/local.js";
import { runIngest } from "./analytics/run.js";
import { createGithubNotifier } from "./notify.js";

// Runs on the user's computer, never in Actions: the export holds follower demographics and must not reach GitHub.
const files = process.argv.slice(2);
if (!files.length) {
  console.error("Usage: npm run ingest -- <export.xlsx> [more.xlsx ...]");
  process.exit(1);
}

// npm runs scripts from the engine folder; INIT_CWD is where the user typed the command.
const cwd = process.env.INIT_CWD ?? process.cwd();
try {
  const dataDir = await resolveDataDir(process.env.DATA_DIR, fileURLToPath(new URL("..", import.meta.url)), cwd);
  const r = await runIngest({
    source: createExportSource(files.map((f) => resolve(cwd, f))),
    dataDir,
    now: new Date(),
    git: createLocalGit(),
    // Resolved only after every file parsed, so a bad export never runs `gh auth token`.
    notifier: () => {
      const auth = githubAuth({ env: process.env, exec: execFile, dataDir });
      if (!auth.ok) console.log(`The note issue will be skipped: ${auth.reason}.`);
      return auth.ok ? createGithubNotifier({ token: auth.token, repo: auth.repo }) : null;
    },
    out: (line) => console.log(line),
  });
  if (r.status === "failed") {
    for (const f of r.failures) console.error(`${f.label}: ${f.message}`);
    console.error("Nothing was changed: analytics/metrics.json was not touched and no issue was opened.");
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
