import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { addDays } from "./config.js";

export const PostRecordSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["publishing", "published"]),
  language: z.enum(["en", "tr"]),
  topicSummary: z.string(),
  candidate: z.object({
    id: z.string(),
    kind: z.enum(["github", "rss", "idea"]),
    title: z.string(),
    url: z.string().optional(),
  }),
  text: z.string(),
  reviewAttempts: z.number().int(),
  /** 1–2 topic tags from topic selection; records written before v0.5.0 have none and count as "etiketsiz". */
  topicTags: z.array(z.string()).optional(),
  urn: z.string().optional(),
  url: z.string().optional(),
});
export type PostRecord = z.infer<typeof PostRecordSchema>;

const FILE = /^\d{4}-\d{2}-\d{2}\.json$/;

export function postPath(date: string): string {
  return `posts/${date}.json`;
}

export async function loadPosts(dataDir: string): Promise<PostRecord[]> {
  const dir = join(dataDir, "posts");
  const names = await readdir(dir).catch(() => [] as string[]);
  const records: PostRecord[] = [];
  for (const name of names.filter((n) => FILE.test(n))) {
    const parsed = PostRecordSchema.safeParse(JSON.parse(await readFile(join(dir, name), "utf8")));
    if (!parsed.success) throw new Error(`Malformed post record posts/${name}: ${z.prettifyError(parsed.error)}`);
    records.push(parsed.data);
  }
  return records.sort((a, b) => a.date.localeCompare(b.date));
}

export async function savePost(dataDir: string, record: PostRecord): Promise<string> {
  const rel = postPath(record.date);
  await mkdir(join(dataDir, "posts"), { recursive: true });
  await writeFile(join(dataDir, rel), JSON.stringify(record, null, 2) + "\n");
  return rel;
}

export function recentTopics(posts: PostRecord[], today: string, days: number): string[] {
  const from = addDays(today, -days);
  return posts.filter((p) => p.status === "published" && p.date >= from && p.date < today).map((p) => p.topicSummary);
}

/** Tags already used on published posts, most used first, so the selector can reuse them. */
export function knownTopicTags(posts: PostRecord[], max = 30): string[] {
  const counts = new Map<string, number>();
  for (const p of posts) {
    if (p.status !== "published") continue;
    for (const tag of p.topicTags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([tag]) => tag);
}
