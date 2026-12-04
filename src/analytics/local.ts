import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Runs a program without a shell and returns its trimmed stdout; throws on a non-zero exit. */
export type Exec = (file: string, args: string[]) => string;

export const execFile: Exec = (file, args) => execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

async function isDir(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null))?.isDirectory() ?? false;
}

/**
 * The data repo for a local ingest: DATA_DIR (relative to `cwd`) or ../linkedin-data next to the engine.
 * It must be a git checkout with a posts/ folder, so a wrong path fails before anything is read or written.
 */
export async function resolveDataDir(envValue: string | undefined, engineRoot: string, cwd: string): Promise<string> {
  const dir = envValue ? resolve(cwd, envValue) : resolve(engineRoot, "..", "linkedin-data");
  if (!(await isDir(join(dir, ".git"))) || !(await isDir(join(dir, "posts")))) {
    throw new Error(`${dir} is not the data repo (it needs a .git and a posts/ folder). Set DATA_DIR to your data repo, for example DATA_DIR=../linkedin-data.`);
  }
  return dir;
}

/** GitHub owner/name: letters, digits, dot, underscore and dash, never "." or ".." alone. */
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function isRepoName(repo: string): boolean {
  return REPO.test(repo) && repo.split("/").every((part) => part !== "." && part !== "..");
}

/** owner/name from a GitHub remote URL (https, ssh://git@github.com[:port]/ or scp-like git@github.com:), or null. */
export function repoFromRemote(url: string): string | null {
  const m = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com(?::\d+)?\/|git@github\.com:)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(url.trim());
  const repo = m ? `${m[1]}/${m[2]}` : "";
  return isRepoName(repo) ? repo : null;
}

export type GithubAuth = { ok: true; token: string; repo: string } | { ok: false; reason: string };

/** The user's own GitHub auth for the note issue: GITHUB_TOKEN or `gh auth token`, and GITHUB_REPOSITORY or the data repo's origin. */
export function githubAuth(a: { env: NodeJS.ProcessEnv; exec: Exec; dataDir: string }): GithubAuth {
  let token = a.env.GITHUB_TOKEN ?? "";
  if (!token) {
    try {
      token = a.exec("gh", ["auth", "token"]);
    } catch {
      return { ok: false, reason: "no GITHUB_TOKEN and `gh auth token` failed (run `gh auth login`)" };
    }
  }
  if (!token) return { ok: false, reason: "no GITHUB_TOKEN and `gh auth token` printed nothing" };
  let repo = a.env.GITHUB_REPOSITORY ?? "";
  if (!repo) {
    try {
      repo = repoFromRemote(a.exec("git", ["-C", a.dataDir, "remote", "get-url", "origin"])) ?? "";
    } catch {
      repo = "";
    }
  }
  if (!repo) return { ok: false, reason: "the data repo has no GitHub origin remote; set GITHUB_REPOSITORY=<owner>/<repo>" };
  if (!isRepoName(repo)) return { ok: false, reason: `GITHUB_REPOSITORY must look like <owner>/<repo>, got ${JSON.stringify(repo.slice(0, 100))}` };
  return { ok: true, token, repo };
}

/** A git step failed; the message tells the user what state the data repo is in and what to run. */
export class LocalGitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalGitError";
  }
}

function gitMessage(err: unknown): string {
  const e = err as { stderr?: unknown; message?: string };
  const text = typeof e.stderr === "string" && e.stderr.trim() ? e.stderr : (e.message ?? String(err));
  return text.trim().split("\n").slice(-3).join(" ").slice(0, 300);
}

export interface LocalGit {
  /** Pulls with --rebase --autostash; throws LocalGitError with recovery steps when it fails. */
  pullRebase(cwd: string): void;
  /** Commits exactly `paths`; other staged or unstaged changes stay as they are. */
  commit(cwd: string, paths: string[], message: string): void;
  /** True when `path` has uncommitted changes (or is untracked), e.g. numbers saved by a run whose commit failed. */
  hasUncommitted(cwd: string, path: string): boolean;
  /**
   * Pushes when the branch is ahead of its upstream, including commits an earlier failed push left behind.
   * Returns the number of commits pushed; throws LocalGitError when the push fails.
   */
  pushPending(cwd: string): number;
}

/**
 * Git with the user's own identity and credentials. Unlike src/git.ts (made for Actions) it never sets user.name or
 * user.email. --autostash lets a pull run while the user has unrelated uncommitted changes.
 */
export function createLocalGit(exec: Exec = execFile): LocalGit {
  const git = (cwd: string, ...args: string[]) => exec("git", ["-C", cwd, ...args]);
  const pullRebase = (cwd: string) => {
    try {
      git(cwd, "pull", "--rebase", "--autostash");
    } catch (err) {
      const rebasing = existsSync(join(cwd, ".git", "rebase-merge")) || existsSync(join(cwd, ".git", "rebase-apply"));
      if (rebasing) {
        throw new LocalGitError(
          [
            `git pull --rebase stopped on a conflict in ${cwd} (${gitMessage(err)}). Nothing was pushed.`,
            "To get back to where you were:",
            `  git -C ${cwd} rebase --abort`,
            `  git -C ${cwd} stash list    (uncommitted work that --autostash put aside shows up here; restore it with git -C ${cwd} stash pop)`,
            "Then bring the data repo up to date by hand and run the ingest again.",
          ].join("\n"),
        );
      }
      throw new LocalGitError(`git pull --rebase failed in ${cwd} (${gitMessage(err)}). Nothing was pushed. Check it with: git -C ${cwd} status`);
    }
  };
  return {
    pullRebase,
    commit(cwd, paths, message) {
      git(cwd, "add", "--", ...paths);
      git(cwd, "commit", "-m", message, "--", ...paths);
    },
    hasUncommitted: (cwd, path) => git(cwd, "status", "--porcelain", "--", path) !== "",
    pushPending(cwd) {
      let ahead: number;
      try {
        ahead = Number(git(cwd, "rev-list", "--count", "@{u}..HEAD"));
      } catch (err) {
        throw new LocalGitError(`Could not compare ${cwd} with its upstream branch (${gitMessage(err)}). Check it with: git -C ${cwd} status`);
      }
      if (!ahead) return 0;
      pullRebase(cwd);
      try {
        git(cwd, "push");
      } catch (err) {
        throw new LocalGitError(`The push failed (${gitMessage(err)}). analytics/metrics.json is committed locally; run: git -C ${cwd} push`);
      }
      return ahead;
    },
  };
}
