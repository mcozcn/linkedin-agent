import { z } from "zod";

export type EngageType = "reply" | "comment" | "dm" | "debate";
export const ENGAGE_TYPES: readonly EngageType[] = ["reply", "comment", "dm", "debate"];
export const ENGAGE_LABEL = "engage";
/** What the weekly cleanup writes over the body of an old engage issue. */
export const REDACTED = "[silindi]";
export const RETENTION_DAYS = 30;
/** Debate drafts wrap claims the author must verify as "[kontrol et: ...]". */
export const CHECK_MARKER = /\[\s*kontrol et/i;

export interface EngageInput {
  type: EngageType;
  text: string;
  context?: string;
}

export type MissingField = "type" | "text";
export type ParsedForm = { ok: true; input: EngageInput } | { ok: false; missing: MissingField[] };

// An issue form renders each field as "### <label>" and the answer below it; an empty optional field becomes "_No response_".
// Only the three known labels start a section, so a "###" line inside the pasted text stays part of the text.
const HEADING = /^###\s+(type|text|context)\s*$/i;
const NO_RESPONSE = "_No response_";

function normalize(s: string): string {
  return s
    .split("\n")
    .map((line) => line.replace(/\s+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function parseEngageForm(body: string | null): ParsedForm {
  const sections = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of (body ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const m = HEADING.exec(line.trim());
    if (m) {
      current = [];
      sections.set(m[1].toLowerCase(), current);
    } else {
      current?.push(line);
    }
  }
  const field = (key: string): string => {
    const value = normalize((sections.get(key) ?? []).join("\n"));
    return value === NO_RESPONSE ? "" : value;
  };

  const type = ENGAGE_TYPES.find((t) => t === field("type").toLowerCase());
  const text = field("text");
  if (!type || !text) {
    const missing: MissingField[] = [];
    if (!type) missing.push("type");
    if (!text) missing.push("text");
    return { ok: false, missing };
  }
  const context = field("context");
  return { ok: true, input: { type, text, ...(context ? { context } : {}) } };
}

const IssueEventSchema = z.object({
  issue: z.object({ number: z.number().int().positive() }),
  sender: z.object({ login: z.string().min(1) }),
});

/** Reads the `issues` event payload that GitHub Actions writes to GITHUB_EVENT_PATH. */
export function parseIssueEvent(json: unknown): { issueNumber: number; sender: string } {
  const r = IssueEventSchema.safeParse(json);
  if (!r.success) throw new Error("The workflow event is not an issues event with an issue number and a sender");
  return { issueNumber: r.data.issue.number, sender: r.data.sender.login };
}

/** A fence longer than any backtick run in the text, so the text cannot close its own block. */
export function fenceFor(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  return "`".repeat(Math.max(3, longest + 1));
}

/** A fenced text block: GitHub renders nothing inside it, so an @name in a draft notifies nobody. */
export function textBlock(text: string): string {
  const fence = fenceFor(text);
  return `${fence}text\n${text}\n${fence}`;
}

/** One line of model-written or pasted text, safe to show as Markdown: no formatting, links, images or @-mentions. */
export function plainLine(s: string): string {
  return s
    .replace(/\s+/g, " ")
    .trim()
    // "&" first, so a pasted entity such as &#64; shows as text instead of decoding to "@" after the escaping below.
    .replace(/&/g, "&amp;")
    .replace(/[\\`*_[\]<>!#|~]/g, (c) => `\\${c}`)
    .replace(/@/g, "@​");
}

const RETRY = `To try again, remove the \`${ENGAGE_LABEL}\` label and add it again.`;

export function formatDraftsComment(args: { type: EngageType; limit: number; dropped: number; drafts: { text: string; note: string }[] }): string {
  const n = args.drafts.length;
  const parts = [`${n} ${args.type} draft${n === 1 ? "" : "s"}. Copy one, edit it if you like, and send it yourself on LinkedIn.`];
  args.drafts.forEach((d, i) => {
    const note = d.note.trim() ? `: ${plainLine(d.note)}` : "";
    parts.push(`**Draft ${i + 1}** (${d.text.length}/${args.limit} characters)${note}`, textBlock(d.text));
  });
  if (args.drafts.some((d) => CHECK_MARKER.test(d.text))) {
    parts.push(`Claims marked [kontrol et] did not come from the thread or your note. Verify each one, or delete it, before you send.`);
  }
  if (args.dropped) {
    parts.push(`${args.dropped} more draft${args.dropped === 1 ? "" : "s"} broke a hard rule and ${args.dropped === 1 ? "was" : "were"} dropped.`);
  }
  parts.push(`This issue is now closed. After ${RETENTION_DAYS} days the weekly job replaces its text with ${REDACTED} and deletes these comments.`);
  return parts.join("\n\n");
}

const FIELD_NAMES: Record<MissingField, string> = {
  type: "Type (reply, comment, dm or debate)",
  text: "Text (what you want to answer)",
};

export function formatMissingComment(missing: MissingField[]): string {
  const names = missing.map((m) => `**${FIELD_NAMES[m]}**`).join(" and ");
  return `No drafts yet: please fill in ${names}. Edit the issue first. ${RETRY}`;
}

export function formatRejectedComment(reasons: string[]): string {
  return ["Every draft broke a hard rule, so none is shown. Reasons:", ...reasons.map((r) => `- ${plainLine(r)}`), "", `The issue stays open. ${RETRY}`].join("\n");
}

export function formatErrorComment(message: string): string {
  return `Drafting failed: ${plainLine(message).slice(0, 300)}\n\nThe issue stays open. ${RETRY}`;
}
