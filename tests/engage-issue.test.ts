import { describe, it, expect } from "vitest";
import {
  fenceFor,
  formatDraftsComment,
  formatErrorComment,
  formatMissingComment,
  formatRejectedComment,
  parseEngageForm,
  parseIssueEvent,
  plainLine,
} from "../src/engage/issue.js";

const form = (type: string, text: string, context = "_No response_") => `### Type\n\n${type}\n\n### Text\n\n${text}\n\n### Context\n\n${context}`;

describe("parseEngageForm", () => {
  it("reads a filled form and drops an empty context", () => {
    expect(parseEngageForm(form("reply", "Nice post, but how do you test it?"))).toEqual({
      ok: true,
      input: { type: "reply", text: "Nice post, but how do you test it?" },
    });
  });

  it("keeps the context and accepts any case for the type", () => {
    expect(parseEngageForm(form("DM", "Hi, are you free for a call?", "A recruiter I do not know"))).toEqual({
      ok: true,
      input: { type: "dm", text: "Hi, are you free for a call?", context: "A recruiter I do not know" },
    });
  });

  it("reports a missing or unknown type", () => {
    expect(parseEngageForm(form("_No response_", "Some text"))).toEqual({ ok: false, missing: ["type"] });
    expect(parseEngageForm(form("tweet", "Some text"))).toEqual({ ok: false, missing: ["type"] });
  });

  it("reports empty text, and both fields for an empty body", () => {
    expect(parseEngageForm(form("comment", "   "))).toEqual({ ok: false, missing: ["text"] });
    expect(parseEngageForm(null)).toEqual({ ok: false, missing: ["type", "text"] });
  });

  it("normalises CRLF, trailing spaces and runs of blank lines", () => {
    const body = "### Type\r\n\r\nreply\r\n\r\n### Text\r\n\r\n  First line   \r\n\r\n\r\n\r\nSecond line \t\r\n\r\n### Context\r\n\r\n_No response_\r\n";
    expect(parseEngageForm(body)).toEqual({ ok: true, input: { type: "reply", text: "First line\n\nSecond line" } });
  });

  it("keeps other ### headings that are part of the pasted text", () => {
    expect(parseEngageForm(form("comment", "### My take\nShip small"))).toMatchObject({ ok: true, input: { text: "### My take\nShip small" } });
  });
});

describe("parseEngageForm debate", () => {
  it("accepts debate as a type", () => {
    const r = parseEngageForm("### Type\n\ndebate\n\n### Text\n\nthread\n\n### Context\n\nmy point");
    expect(r).toEqual({ ok: true, input: { type: "debate", text: "thread", context: "my point" } });
  });
});

describe("parseIssueEvent", () => {
  it("reads the issue number and sender", () => {
    expect(parseIssueEvent({ action: "labeled", issue: { number: 12, user: { login: "me" } }, sender: { login: "me" } })).toEqual({ issueNumber: 12, sender: "me" });
  });

  it("rejects a payload without an issue", () => {
    expect(() => parseIssueEvent({ sender: { login: "me" } })).toThrow("issues event");
  });
});

describe("fenceFor", () => {
  it("uses three backticks unless the text has a longer run", () => {
    expect(fenceFor("plain")).toBe("```");
    expect(fenceFor("use `x` here")).toBe("```");
    expect(fenceFor("a ``` b")).toBe("````");
    expect(fenceFor("````")).toBe("`````");
  });
});

describe("plainLine", () => {
  it("flattens whitespace, escapes Markdown and breaks @-mentions", () => {
    const out = plainLine("Ask @alice\n![x](https://t.test/p.png)");
    expect(out).toContain("@​alice");
    expect(out).not.toContain("![");
    expect(out).not.toContain("\n");
  });

  it("escapes & so entities stay text after GitHub decodes them", () => {
    expect(plainLine("&#64;alice")).toBe("&amp;\\#64;alice");
    expect(plainLine("&lt;b&gt;")).toBe("&amp;lt;b&amp;gt;");
  });
});

describe("formatDraftsComment", () => {
  it("puts every draft in its own text block with a note and a character count", () => {
    const c = formatDraftsComment({
      type: "reply",
      limit: 1250,
      dropped: 1,
      drafts: [
        { text: "Thanks @bob, the trick is X.", note: "Direct" },
        { text: "Second", note: "Question" },
      ],
    });
    expect(c).toContain("```text\nThanks @bob, the trick is X.\n```");
    expect(c).toContain("```text\nSecond\n```");
    expect(c).toContain("**Draft 1** (28/1250 characters): Direct");
    expect(c).toContain("1 more draft broke a hard rule");
    expect(c).toContain("[silindi]");
  });

  it("warns to verify [kontrol et] claims only when a draft has one", () => {
    const flagged = formatDraftsComment({ type: "debate", limit: 1250, dropped: 0, drafts: [{ text: "Actually [kontrol et: v5 added this] it changed.", note: "" }] });
    expect(flagged).toContain("[kontrol et]");
    expect(flagged).toMatch(/verify/i);
    expect(formatDraftsComment({ type: "debate", limit: 1250, dropped: 0, drafts: [{ text: "[Kontrol et: a claim]", note: "" }] })).toMatch(/verify/i);
    const clean = formatDraftsComment({ type: "debate", limit: 1250, dropped: 0, drafts: [{ text: "Plain answer.", note: "" }] });
    expect(clean).not.toMatch(/verify/i);
  });

  it("omits the note cleanly when it is empty", () => {
    const c = formatDraftsComment({ type: "reply", limit: 1250, dropped: 0, drafts: [{ text: "Hi", note: "" }] });
    expect(c).toContain("**Draft 1** (2/1250 characters)\n\n```text\nHi\n```");
    expect(c).not.toContain("characters):");
  });

  it("opens a longer fence when a draft contains ```", () => {
    const c = formatDraftsComment({ type: "comment", limit: 1250, dropped: 0, drafts: [{ text: "Run ```npm test``` first", note: "n" }] });
    expect(c).toContain("````text\nRun ```npm test``` first\n````");
  });
});

describe("other comments", () => {
  it("names missing fields, lists rejection reasons and reports errors, each with the retry hint", () => {
    const missing = formatMissingComment(["type", "text"]);
    expect(missing).toContain("**Type (reply, comment, dm or debate)**");
    expect(missing).toContain("**Text (what you want to answer)**");

    const rejected = formatRejectedComment(['Draft 1: Contains forbidden term "Acme".']);
    expect(rejected).toContain('- Draft 1: Contains forbidden term "Acme".');

    const error = formatErrorComment("Claude CLI error (timeout)");
    expect(error).toContain("Drafting failed: Claude CLI error (timeout)");

    for (const c of [missing, rejected, error]) expect(c).toContain("`engage` label");
  });
});
