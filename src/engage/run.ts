import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AskJson } from "../claude.js";
import type { IssuesClient } from "../github-issues.js";
import { PENDING_MARKER, STYLE_GUIDE_PATH } from "../pipeline.js";
import { loadSettings } from "../settings.js";
import { draftEngagement, ENGAGE_LIMITS, type DraftOutcome } from "./draft.js";
import { ENGAGE_LABEL, formatDraftsComment, formatErrorComment, formatMissingComment, formatRejectedComment, parseEngageForm } from "./issue.js";

export interface EngageDeps {
  askJson: AskJson;
  issues: IssuesClient;
  dataDir: string;
  /** The repository owner's login (GITHUB_REPOSITORY_OWNER). */
  owner: string;
  issueNumber: number;
  /** The login that triggered the event (opened the issue or added the label). */
  sender: string;
  log: (line: string) => void;
}

export type EngageStatus = "skipped" | "missing_fields" | "no_style_guide" | "error" | "rejected" | "drafted";

export interface EngageResult {
  status: EngageStatus;
  drafts: number;
  dropped: number;
}

export async function runEngage(d: EngageDeps): Promise<EngageResult> {
  // The log carries the status and counts only: never the pasted text or a draft.
  const done = (status: EngageStatus, drafts = 0, dropped = 0): EngageResult => {
    d.log(`engage #${d.issueNumber}: ${status}, ${drafts} draft(s) posted, ${dropped} dropped`);
    return { status, drafts, dropped };
  };

  // Gate before anything else: the owner opened the issue, the owner triggered this run, the issue is open and labelled.
  const issue = await d.issues.get(d.issueNumber);
  const ownerOnly = issue.user?.login === d.owner && d.sender === d.owner;
  const labelled = issue.labels.some((l) => l.name === ENGAGE_LABEL);
  if (!ownerOnly || !labelled || issue.state !== "open" || issue.pull_request) return done("skipped");

  const form = parseEngageForm(issue.body);
  if (!form.ok) {
    await d.issues.comment(issue.number, formatMissingComment(form.missing));
    return done("missing_fields");
  }

  let outcome: DraftOutcome;
  try {
    const settings = await loadSettings(d.dataDir);
    const styleGuide = await readFile(join(d.dataDir, STYLE_GUIDE_PATH), "utf8").catch(() => "");
    if (!styleGuide.trim() || styleGuide.includes(PENDING_MARKER)) {
      await d.issues.comment(
        issue.number,
        `No style guide yet. Run /linkedin-voice in this repo and push ${STYLE_GUIDE_PATH}, then remove the \`${ENGAGE_LABEL}\` label and add it again.`,
      );
      return done("no_style_guide");
    }
    outcome = await draftEngagement({ askJson: d.askJson, input: form.input, styleGuide, forbiddenTerms: settings.guard.forbiddenTerms });
  } catch (err) {
    await d.issues.comment(issue.number, formatErrorComment((err as Error).message));
    return done("error");
  }

  if (!outcome.ok) {
    await d.issues.comment(issue.number, formatRejectedComment(outcome.reasons));
    return done("rejected");
  }

  await d.issues.comment(
    issue.number,
    formatDraftsComment({ type: form.input.type, limit: ENGAGE_LIMITS[form.input.type], dropped: outcome.dropped, drafts: outcome.drafts }),
  );
  await d.issues.close(issue.number);
  return done("drafted", outcome.drafts.length, outcome.dropped);
}
