import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { groupStats, performanceHint, postStats } from "./analytics/stats.js";
import { joinPosts, loadMetrics } from "./analytics/store.js";
import type { AskJson } from "./claude.js";
import { collectCandidates } from "./collect.js";
import { localDate } from "./config.js";
import { markIdeaDone, parseOpenIdeas } from "./ideas.js";
import { pickLanguage } from "./language.js";
import type { LinkedInClient } from "./linkedin.js";
import type { Notification, Notifier } from "./notify.js";
import { knownTopicTags, loadPosts, postPath, recentTopics, savePost, type PostRecord } from "./posts.js";
import { selectTopic } from "./select.js";
import { loadSettings } from "./settings.js";
import { tokenStatus } from "./token.js";
import type { Language } from "./types.js";
import { writeReviewedPost } from "./write.js";

export const STYLE_GUIDE_PATH = "voice/style-guide.md";
export const PENDING_MARKER = "<!-- linkedin-voice:pending -->";
const P = "[linkedin-agent]";

export interface PipelineDeps {
  askJson: AskJson;
  dataDir: string;
  now: Date;
  dryRun: boolean;
  tokenExpiresAt: string;
  githubToken: string | null;
  linkedin: LinkedInClient | null;
  notifier: Notifier;
  git: { commitAndPush(cwd: string, paths: string[], message: string): string };
  fetchFn?: typeof fetch;
}

export interface PipelineResult {
  status: "already_posted" | "blocked" | "no_candidates" | "rejected" | "dry_run" | "published";
  date: string;
  detail?: string;
  language?: Language;
  text?: string;
  url?: string;
  sourceErrors: string[];
}

const bullets = (items: string[]) => items.map((i) => `- ${i}`).join("\n");

/**
 * Marks the published idea done in the inbox as it is on disk now: the first push may have pulled in
 * edits, so the line numbers seen at collect time can be stale. The post is already live, so this
 * only warns on failure and reports whether the file changed.
 */
async function tickIdea(dataDir: string, ideasFile: string, ideaText: string): Promise<boolean> {
  try {
    const path = join(dataDir, ideasFile);
    const md = await readFile(path, "utf8");
    const idea = parseOpenIdeas(md).find((i) => i.text === ideaText);
    if (!idea) {
      console.warn(`::warning::The idea "${ideaText}" is no longer open in ${ideasFile}; left the inbox unchanged.`);
      return false;
    }
    await writeFile(path, markIdeaDone(md, idea.line));
    return true;
  } catch (err) {
    console.warn(`::warning::Could not mark the idea done in ${ideasFile}: ${(err as Error).message}`);
    return false;
  }
}

/** The analytics hint for topic selection. Analytics must never stop a post, so any error only warns and drops the hint. */
async function loadPerformanceHint(dataDir: string, posts: PostRecord[], today: string): Promise<string[]> {
  try {
    const metrics = await loadMetrics(dataDir);
    return performanceHint(groupStats(postStats(joinPosts(metrics, posts)), today));
  } catch (err) {
    console.warn(`::warning::Analytics hint skipped: ${(err as Error).message}`);
    return [];
  }
}

export async function runPipeline(d: PipelineDeps): Promise<PipelineResult> {
  const settings = await loadSettings(d.dataDir);
  const date = localDate(d.now, settings.timezone);
  const notify = async (n: Notification) => {
    if (d.dryRun) console.log(`[dry-run] would notify: ${n.title}`);
    else await d.notifier.notify(n);
  };

  // 1. Pre-checks. A record stuck in "publishing" (from any day) comes first so no other alert can hide it.
  const posts = await loadPosts(d.dataDir);
  const stuck = posts.find((p) => p.status === "publishing");
  if (stuck) {
    await notify({
      title: `${P} ${stuck.date}: publish outcome unknown`,
      body: `${postPath(stuck.date)} is stuck in "publishing". Check your LinkedIn profile. If the post is live, set status to "published" and add its urn and url. If not, delete the file. The agent will not post again until then.`,
      dedupe: true,
    });
    return { status: "blocked", date, detail: "record stuck in publishing", sourceErrors: [] };
  }

  const styleGuide = await readFile(join(d.dataDir, STYLE_GUIDE_PATH), "utf8").catch(() => "");
  if (!styleGuide.trim() || styleGuide.includes(PENDING_MARKER)) {
    await notify({ title: `${P} Style guide missing`, body: `Run /linkedin-voice in this repo to create ${STYLE_GUIDE_PATH}, then commit and push it.`, dedupe: true });
    return { status: "blocked", date, detail: "style guide missing", sourceErrors: [] };
  }

  if (posts.some((p) => p.date === date && p.status === "published")) return { status: "already_posted", date, sourceErrors: [] };

  const token = tokenStatus(d.tokenExpiresAt, d.now);
  if (token.state === "expired") {
    await notify({ title: `${P} LinkedIn token expired on ${token.expiresOn}`, body: "Run `npm run auth -- --repo <owner/data-repo>` in the engine repo to renew it.", dedupe: true });
    return { status: "blocked", date, detail: "token expired", sourceErrors: [] };
  }
  if (token.state === "expiring") {
    try {
      await notify({ title: `${P} LinkedIn token expires on ${token.expiresOn}`, body: `${token.daysLeft} days left. Run \`npm run auth -- --repo <owner/data-repo>\` in the engine repo to renew it.`, dedupe: true });
    } catch (err) {
      console.warn(`::warning::The token-expiry warning could not be sent: ${(err as Error).message}`);
    }
  }

  // 2. Language
  const language = pickLanguage(settings.languageRotation, posts, date);

  // 3. Collect
  const { candidates, errors } = await collectCandidates({ settings, dataDir: d.dataDir, now: d.now, githubToken: d.githubToken, fetchFn: d.fetchFn });
  if (candidates.length === 0) {
    await notify({ title: `${P} ${date}: no material, skipped`, body: `No candidates found.${errors.length ? `\n\nSource errors:\n${bullets(errors)}` : ""}` });
    return { status: "no_candidates", date, sourceErrors: errors };
  }

  // 4. Select, 5. Write, 6. Review
  const selection = await selectTopic({
    askJson: d.askJson,
    candidates,
    recentTopics: recentTopics(posts, date, settings.guard.dedupeDays),
    language,
    knownTags: knownTopicTags(posts),
    performanceHint: await loadPerformanceHint(d.dataDir, posts, date),
  });
  const outcome = await writeReviewedPost({ askJson: d.askJson, candidate: selection.candidate, selection, styleGuide, language, guard: settings.guard });
  if (!outcome.ok) {
    await notify({ title: `${P} ${date}: draft rejected, skipped`, body: `Topic: ${selection.topicSummary}\n\nReasons:\n${bullets(outcome.reasons)}` });
    return { status: "rejected", date, detail: outcome.reasons.join(" | "), language, sourceErrors: errors };
  }
  if (d.dryRun) return { status: "dry_run", date, language, text: outcome.text, sourceErrors: errors };
  if (!d.linkedin) throw new Error("LinkedIn client missing for a live run");

  // 7. Publish, with the record committed first
  const c = selection.candidate;
  const record: PostRecord = {
    date,
    status: "publishing",
    language,
    topicSummary: outcome.draft.topicSummary,
    candidate: { id: c.id, kind: c.kind, title: c.title, ...(c.url ? { url: c.url } : {}) },
    text: outcome.text,
    reviewAttempts: outcome.attempts,
    ...(selection.topicTags.length ? { topicTags: selection.topicTags } : {}),
  };
  const rel = await savePost(d.dataDir, record);
  d.git.commitAndPush(d.dataDir, [rel], `post: ${date} publishing`);

  let live: { urn: string; url: string };
  try {
    live = await d.linkedin.publish(outcome.text);
  } catch (err) {
    throw new Error(`Publishing failed for ${date}; ${rel} stays in "publishing" so the agent will not retry. Check LinkedIn before fixing it by hand. Cause: ${(err as Error).message}`);
  }

  // 8. Record and notify
  await savePost(d.dataDir, { ...record, status: "published", urn: live.urn, url: live.url });
  const paths = [rel];
  if (c.kind === "idea" && (await tickIdea(d.dataDir, settings.sources.ideasFile, c.title))) paths.push(settings.sources.ideasFile);
  try {
    d.git.commitAndPush(d.dataDir, paths, `post: ${date} published`);
  } catch (err) {
    throw new Error(`The post is live at ${live.url} but its record could not be pushed. Set ${rel} to "published" with urn ${live.urn} by hand. Cause: ${(err as Error).message}`);
  }

  const extra = errors.length ? `\n\n---\nSource errors:\n${bullets(errors)}` : "";
  try {
    await notify({ title: `${P} ${date}: published (${language})`, body: `${live.url}\n\n---\n\n${outcome.text}${extra}`, close: true });
  } catch (err) {
    console.warn(`::warning::Published, but the notification failed: ${(err as Error).message}`);
  }
  return { status: "published", date, language, text: outcome.text, url: live.url, sourceErrors: errors };
}
