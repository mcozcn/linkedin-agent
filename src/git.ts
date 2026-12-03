import { execFileSync } from "node:child_process";

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

export function commitAndPush(cwd: string, paths: string[], message: string): string {
  git(cwd, "config", "user.name", "github-actions[bot]");
  git(cwd, "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
  git(cwd, "add", "--", ...paths);
  git(cwd, "commit", "-m", message);
  pushWithRetry(cwd);
  return git(cwd, "rev-parse", "HEAD");
}

/** Rebase onto the remote before each push so a concurrent commit cannot reject it. */
function pushWithRetry(cwd: string, tries = 3): void {
  for (let i = 1; ; i++) {
    try {
      git(cwd, "pull", "--rebase");
      git(cwd, "push");
      return;
    } catch (err) {
      if (i >= tries) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000 * i);
    }
  }
}
