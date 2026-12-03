import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commitAndPush } from "../src/git.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

describe("commitAndPush", () => {
  it("commits the given paths in cwd and pushes to the upstream", async () => {
    const remote = await mkdtemp(join(tmpdir(), "la-remote-"));
    git(remote, "init", "--bare", "-b", "main");
    const work = await mkdtemp(join(tmpdir(), "la-work-"));
    git(work, "init", "-b", "main");
    git(work, "remote", "add", "origin", remote);
    // CI runners have no git identity; give the seed commit one explicitly.
    git(work, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "--allow-empty", "-m", "init");
    git(work, "push", "-u", "origin", "main");

    await writeFile(join(work, "a.txt"), "a");
    await writeFile(join(work, "untracked.txt"), "x");
    const sha = commitAndPush(work, ["a.txt"], "add a");

    expect(git(remote, "rev-parse", "main")).toBe(sha);
    expect(git(work, "log", "-1", "--format=%s")).toBe("add a");
    expect(git(work, "status", "--porcelain")).toBe("?? untracked.txt");
  });
});
