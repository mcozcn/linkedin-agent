import { describe, it, expect, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalGit, githubAuth, repoFromRemote, resolveDataDir, type Exec } from "../src/analytics/local.js";

async function dataRepoNextToEngine() {
  const root = await mkdtemp(join(tmpdir(), "la-local-"));
  await mkdir(join(root, "linkedin-agent"));
  await mkdir(join(root, "linkedin-data", ".git"), { recursive: true });
  await mkdir(join(root, "linkedin-data", "posts"));
  return root;
}

describe("resolveDataDir", () => {
  it("defaults to ../linkedin-data next to the engine and accepts DATA_DIR relative to where the command ran", async () => {
    const root = await dataRepoNextToEngine();
    const engine = join(root, "linkedin-agent");
    expect(await resolveDataDir(undefined, engine, "/elsewhere")).toBe(join(root, "linkedin-data"));
    expect(await resolveDataDir("../linkedin-data", engine, engine)).toBe(join(root, "linkedin-data"));
  });

  it("fails clearly when the folder is not a git checkout with posts/", async () => {
    const root = await dataRepoNextToEngine();
    await mkdir(join(root, "no-posts", ".git"), { recursive: true });
    await mkdir(join(root, "no-git", "posts"), { recursive: true });
    for (const name of ["no-posts", "no-git", "missing"]) {
      await expect(resolveDataDir(name, root, root)).rejects.toThrow(`${join(root, name)} is not the data repo (it needs a .git and a posts/ folder)`);
    }
  });
});

describe("repoFromRemote", () => {
  it("reads owner/name from https, ssh and scp-like remotes", () => {
    expect(repoFromRemote("https://github.com/jane/linkedin-data.git")).toBe("jane/linkedin-data");
    expect(repoFromRemote("https://github.com/jane/linkedin-data")).toBe("jane/linkedin-data");
    expect(repoFromRemote("git@github.com:jane/linkedin-data.git\n")).toBe("jane/linkedin-data");
    expect(repoFromRemote("ssh://git@github.com/jane/linkedin-data.git")).toBe("jane/linkedin-data");
    expect(repoFromRemote("ssh://git@github.com:22/jane/linkedin-data.git")).toBe("jane/linkedin-data");
    expect(repoFromRemote("https://x-access-token@github.com/jane/linkedin-data")).toBe("jane/linkedin-data");
    expect(repoFromRemote("https://gitlab.example.test/jane/data.git")).toBeNull();
  });

  it("only trusts github.com as the host", () => {
    for (const url of [
      "https://evil.test/github.com/jane/data.git",
      "https://notgithub.com/jane/data.git",
      "git@evil.test:github.com/jane/data.git",
      "https://github.com.evil.test/jane/data.git",
      "https://github.com/../data.git",
    ]) {
      expect(repoFromRemote(url), url).toBeNull();
    }
  });
});

describe("githubAuth", () => {
  it("uses GITHUB_TOKEN and GITHUB_REPOSITORY without running anything", () => {
    const exec = vi.fn<Exec>(() => "");
    expect(githubAuth({ env: { GITHUB_TOKEN: "T", GITHUB_REPOSITORY: "jane/data" }, exec, dataDir: "/d" })).toEqual({ ok: true, token: "T", repo: "jane/data" });
    expect(exec).not.toHaveBeenCalled();
  });

  it("falls back to `gh auth token` and the data repo's origin remote", () => {
    const exec = vi.fn<Exec>((file, args) => (file === "gh" ? "gho_fake" : "git@github.com:jane/linkedin-data.git"));
    expect(githubAuth({ env: {}, exec, dataDir: "/d" })).toEqual({ ok: true, token: "gho_fake", repo: "jane/linkedin-data" });
    expect(exec.mock.calls).toEqual([
      ["gh", ["auth", "token"]],
      ["git", ["-C", "/d", "remote", "get-url", "origin"]],
    ]);
  });

  it("explains why the issue will be skipped", () => {
    const noGh = vi.fn<Exec>(() => {
      throw new Error("not logged in");
    });
    expect(githubAuth({ env: {}, exec: noGh, dataDir: "/d" })).toEqual({ ok: false, reason: expect.stringContaining("gh auth login") });
    const noRemote = vi.fn<Exec>((file) => (file === "gh" ? "gho_fake" : "https://gitlab.example.test/x/y.git"));
    expect(githubAuth({ env: {}, exec: noRemote, dataDir: "/d" })).toEqual({ ok: false, reason: expect.stringContaining("GITHUB_REPOSITORY") });
  });

  it("refuses a GITHUB_REPOSITORY that is not owner/name", () => {
    const exec = vi.fn<Exec>(() => "");
    for (const repo of ["jane", "jane/data/x", "jane/data?x=1", "../data", "jane/ data", "https://github.com/jane/data"]) {
      expect(githubAuth({ env: { GITHUB_TOKEN: "T", GITHUB_REPOSITORY: repo }, exec, dataDir: "/d" }), repo).toEqual({
        ok: false,
        reason: expect.stringContaining("GITHUB_REPOSITORY must look like <owner>/<repo>"),
      });
    }
  });
});

describe("createLocalGit", () => {
  it("runs git without a shell and never touches the user's identity", () => {
    const exec = vi.fn<Exec>((_file, args) => (args.includes("rev-list") ? "1" : ""));
    const git = createLocalGit(exec);
    git.pullRebase("/d");
    git.commit("/d", ["analytics/metrics.json"], "analytics: ingest 1 export(s)");
    expect(git.pushPending("/d")).toBe(1);
    expect(exec.mock.calls.map(([file, args]) => [file, ...args].join(" "))).toEqual([
      "git -C /d pull --rebase --autostash",
      "git -C /d add -- analytics/metrics.json",
      "git -C /d commit -m analytics: ingest 1 export(s) -- analytics/metrics.json",
      "git -C /d rev-list --count @{u}..HEAD",
      "git -C /d pull --rebase --autostash",
      "git -C /d push",
    ]);
  });

  it("does not pull or push when nothing is ahead of the upstream", () => {
    const exec = vi.fn<Exec>(() => "0");
    expect(createLocalGit(exec).pushPending("/d")).toBe(0);
    expect(exec.mock.calls.map(([, args]) => args.join(" "))).toEqual(["-C /d rev-list --count @{u}..HEAD"]);
  });

  it("says what to run when a pull fails without a rebase in progress", () => {
    const exec = vi.fn<Exec>(() => {
      throw Object.assign(new Error("Command failed"), { stderr: "fatal: unable to access remote\n" });
    });
    expect(() => createLocalGit(exec).pullRebase("/nowhere")).toThrow(
      "git pull --rebase failed in /nowhere (fatal: unable to access remote). Nothing was pushed. Check it with: git -C /nowhere status",
    );
  });

  it("commits only the given path even with other staged and unstaged changes, and pushes", async () => {
    const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    const remote = await mkdtemp(join(tmpdir(), "la-remote-"));
    run(remote, "init", "--bare", "-b", "main");
    const work = await mkdtemp(join(tmpdir(), "la-work-"));
    run(work, "init", "-b", "main");
    // Test-only identity: CI runners have none, and the code under test must not set one.
    run(work, "config", "user.name", "t");
    run(work, "config", "user.email", "t@example.com");
    run(work, "remote", "add", "origin", remote);
    await writeFile(join(work, "notes.md"), "a");
    run(work, "add", "notes.md");
    run(work, "commit", "-m", "init");
    run(work, "push", "-u", "origin", "main");

    await mkdir(join(work, "analytics"));
    await writeFile(join(work, "analytics", "metrics.json"), "{}\n");
    await writeFile(join(work, "staged.md"), "s");
    run(work, "add", "staged.md");
    await writeFile(join(work, "notes.md"), "edited");

    const git = createLocalGit();
    git.pullRebase(work);
    git.commit(work, ["analytics/metrics.json"], "analytics: ingest 1 export(s)");
    expect(git.pushPending(work)).toBe(1);

    expect(run(remote, "log", "-1", "--format=%s", "main")).toBe("analytics: ingest 1 export(s)");
    expect(run(remote, "show", "--name-only", "--format=", "main")).toBe("analytics/metrics.json");
    expect(run(work, "status", "--porcelain").split("\n").map((l) => l.trim()).sort()).toEqual(["A  staged.md", "M notes.md"]);
  });
});
