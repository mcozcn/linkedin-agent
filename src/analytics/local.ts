import { execFileSync } from "node:child_process";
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

/** owner/name from a GitHub remote URL (https, ssh or scp-like), or null. */
export function repoFromRemote(url: string): string | null {
  const m = /github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(url.trim());
  return m ? `${m[1]}/${m[2]}` : null;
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
  return { ok: true, token, repo };
}

export interface LocalGit {
  pullRebase(cwd: string): void;
  /** Commits exactly `paths` (other staged or unstaged changes stay as they are) and pushes. */
  commitAndPush(cwd: string, paths: string[], message: string): void;
}

/**
 * Git with the user's own identity and credentials. Unlike src/git.ts (made for Actions) it never sets user.name or
 * user.email. --autostash lets a pull run while the user has unrelated uncommitted changes.
 */
export function createLocalGit(exec: Exec = execFile): LocalGit {
  const git = (cwd: string, ...args: string[]) => exec("git", ["-C", cwd, ...args]);
  return {
    pullRebase(cwd) {
      git(cwd, "pull", "--rebase", "--autostash");
    },
    commitAndPush(cwd, paths, message) {
      git(cwd, "add", "--", ...paths);
      git(cwd, "commit", "-m", message, "--", ...paths);
      git(cwd, "pull", "--rebase", "--autostash");
      git(cwd, "push");
    },
  };
}
