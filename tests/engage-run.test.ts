import { describe, it, expect, vi } from "vitest";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runEngage, type EngageDeps } from "../src/engage/run.js";
import type { GithubIssue, IssuesClient } from "../src/github-issues.js";
import { PENDING_MARKER } from "../src/pipeline.js";

const PASTED = "Great post! How do you keep tests fast?";
const DRAFT = "We split the suite: unit tests on every push, the slow ones nightly.";
const body = (type = "reply", text = PASTED) => `### Type\n\n${type}\n\n### Text\n\n${text}\n\n### Context\n\n_No response_`;

function issue(over: Partial<GithubIssue> = {}): GithubIssue {
  return { number: 7, title: "[engage] x", body: body(), state: "open", user: { login: "me" }, labels: [{ name: "engage" }], closed_at: null, ...over };
}

function fakeIssues(i: GithubIssue) {
  return {
    get: vi.fn(async (_n: number) => i),
    comment: vi.fn(async (_n: number, _body: string) => {}),
    close: vi.fn(async (_n: number) => {}),
    updateBody: vi.fn(async (_n: number, _body: string) => {}),
    listClosedByLabel: vi.fn(async (_label: string): Promise<GithubIssue[]> => []),
    listComments: vi.fn(async (_n: number) => []),
    deleteComment: vi.fn(async (_id: number) => {}),
  } satisfies IssuesClient;
}

async function dataDir(styleGuide = "# Style\nShort sentences.") {
  const dir = await mkdtemp(join(tmpdir(), "la-engage-"));
  await writeFile(join(dir, "agent.config.json"), JSON.stringify({ timezone: "Europe/Istanbul", languageRotation: ["en"], sources: {}, guard: { forbiddenTerms: ["Acme"] } }));
  await mkdir(join(dir, "voice"));
  await writeFile(join(dir, "voice", "style-guide.md"), styleGuide);
  return dir;
}

async function deps(i: GithubIssue, over: Partial<EngageDeps> = {}) {
  const issues = fakeIssues(i);
  const askJson = vi.fn(async (_args: any) => ({
    drafts: [
      { text: DRAFT, note: "Concrete" },
      { text: "See https://x.test for more", note: "Link" },
    ],
  }));
  const lines: string[] = [];
  const d: EngageDeps = { askJson: askJson as any, issues, dataDir: await dataDir(), owner: "me", issueNumber: 7, sender: "me", log: (l) => lines.push(l), ...over };
  return { d, issues, askJson, lines };
}

describe("runEngage", () => {
  it("posts the drafts, closes the issue and logs only counts", async () => {
    const { d, issues, askJson, lines } = await deps(issue());
    expect(await runEngage(d)).toEqual({ status: "drafted", drafts: 1, dropped: 1 });
    expect(askJson.mock.calls[0][0].user).toContain(`<source_material>\n${PASTED}\n</source_material>`);
    expect(issues.comment.mock.calls[0][0]).toBe(7);
    expect(issues.comment.mock.calls[0][1]).toContain("```text\n" + DRAFT + "\n```");
    expect(issues.close).toHaveBeenCalledWith(7);
    const log = lines.join("\n");
    expect(log).toContain("engage #7: drafted, 1 draft(s) posted, 1 dropped");
    expect(log).not.toContain(PASTED);
    expect(log).not.toContain(DRAFT);
  });

  const skipCases: [string, Partial<GithubIssue>, string][] = [
    ["someone else opened the issue", { user: { login: "stranger" } }, "me"],
    ["someone else added the label", {}, "stranger"],
    ["the engage label is missing", { labels: [{ name: "bug" }] }, "me"],
    ["the issue is already closed", { state: "closed" }, "me"],
  ];
  it.each(skipCases)("does nothing when %s", async (_why, over, sender) => {
    const { d, issues, askJson } = await deps(issue(over), { sender });
    expect(await runEngage(d)).toEqual({ status: "skipped", drafts: 0, dropped: 0 });
    expect(askJson).not.toHaveBeenCalled();
    expect(issues.comment).not.toHaveBeenCalled();
    expect(issues.close).not.toHaveBeenCalled();
  });

  it("names the missing field, keeps the issue open and skips Claude", async () => {
    const { d, issues, askJson } = await deps(issue({ body: body("_No response_") }));
    expect(await runEngage(d)).toEqual({ status: "missing_fields", drafts: 0, dropped: 0 });
    expect(issues.comment.mock.calls[0][1]).toContain("**Type (reply, comment, dm or debate)**");
    expect(askJson).not.toHaveBeenCalled();
    expect(issues.close).not.toHaveBeenCalled();
  });

  it("asks for a style guide before drafting", async () => {
    const { d, issues, askJson } = await deps(issue(), { dataDir: await dataDir(`${PENDING_MARKER}\n`) });
    expect(await runEngage(d)).toEqual({ status: "no_style_guide", drafts: 0, dropped: 0 });
    expect(issues.comment.mock.calls[0][1]).toContain("/linkedin-voice");
    expect(askJson).not.toHaveBeenCalled();
  });

  it("posts a short error and keeps the issue open when Claude fails", async () => {
    const failing = vi.fn(async () => {
      throw new Error("Claude CLI error (timeout)");
    });
    const { d, issues } = await deps(issue(), { askJson: failing as any });
    expect(await runEngage(d)).toEqual({ status: "error", drafts: 0, dropped: 0 });
    expect(issues.comment.mock.calls[0][1]).toContain("Drafting failed: Claude CLI error (timeout)");
    expect(issues.close).not.toHaveBeenCalled();
  });

  it("posts the reasons and keeps the issue open when every draft breaks a rule", async () => {
    const rejecting = vi.fn(async (_args: any) => ({ drafts: [{ text: "We at Acme ship daily", note: "n" }] }));
    const { d, issues, lines } = await deps(issue(), { askJson: rejecting as any });
    expect(await runEngage(d)).toEqual({ status: "rejected", drafts: 0, dropped: 0 });
    expect(issues.comment.mock.calls[0][1]).toContain('Draft 1: Contains forbidden term "Acme".');
    expect(issues.close).not.toHaveBeenCalled();
    expect(lines.join("\n")).not.toContain("We at Acme");
  });
});
