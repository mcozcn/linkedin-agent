import { describe, it, expect } from "vitest";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { knownTopicTags, loadPosts, postPath, recentTopics, savePost, type PostRecord } from "../src/posts.js";
import { pickLanguage } from "../src/language.js";

const rec = (date: string, over: Partial<PostRecord> = {}): PostRecord => ({
  date,
  status: "published",
  language: "en",
  topicSummary: `topic ${date}`,
  candidate: { id: "idea:1", kind: "idea", title: "t" },
  text: "hello",
  reviewAttempts: 1,
  ...over,
});

describe("post records", () => {
  it("saves and loads records sorted by date, ignoring other files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "la-posts-"));
    expect(await loadPosts(dir)).toEqual([]); // no posts/ dir yet
    expect(await savePost(dir, rec("2026-12-02"))).toBe("posts/2026-12-02.json");
    await savePost(dir, rec("2026-12-01", { status: "publishing" }));
    await writeFile(join(dir, "posts", ".gitkeep"), "");
    const posts = await loadPosts(dir);
    expect(posts.map((p) => p.date)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(posts[0].status).toBe("publishing");
    expect(postPath("2026-12-01")).toBe("posts/2026-12-01.json");
  });

  it("fails loudly on a malformed record", async () => {
    const dir = await mkdtemp(join(tmpdir(), "la-posts-"));
    await mkdir(join(dir, "posts"));
    await writeFile(join(dir, "posts", "2026-12-01.json"), JSON.stringify({ date: "2026-12-01" }));
    await expect(loadPosts(dir)).rejects.toThrow("2026-12-01.json");
  });

  it("loads records written before topic tags existed", async () => {
    const dir = await mkdtemp(join(tmpdir(), "la-posts-"));
    await savePost(dir, rec("2026-12-01"));
    await savePost(dir, rec("2026-12-02", { topicTags: ["testing"] }));
    expect((await loadPosts(dir)).map((p) => p.topicTags)).toEqual([undefined, ["testing"]]);
  });

  it("knownTopicTags lists published tags, most used first", () => {
    const posts = [
      rec("2026-11-01", { topicTags: ["career"] }),
      rec("2026-11-02", { topicTags: ["testing", "career"] }),
      rec("2026-11-03", { topicTags: ["testing"] }),
      rec("2026-11-04", { topicTags: ["testing"], status: "publishing" }),
      rec("2026-11-05"),
      rec("2026-11-06", { topicTags: ["ai agents"] }),
    ];
    expect(knownTopicTags(posts)).toEqual(["career", "testing", "ai agents"]);
    expect(knownTopicTags(posts, 1)).toEqual(["career"]);
  });

  it("recentTopics returns published topics inside the window", () => {
    const posts = [rec("2026-10-01"), rec("2026-11-20"), rec("2026-11-25", { status: "publishing" }), rec("2026-12-02")];
    expect(recentTopics(posts, "2026-12-03", 30)).toEqual(["topic 2026-11-20", "topic 2026-12-02"]);
  });
});

describe("pickLanguage", () => {
  const rotation = ["en", "tr", "en"] as const;
  it("starts each week at the beginning of the rotation", () => {
    expect(pickLanguage([...rotation], [rec("2026-11-26")], "2026-12-01")).toBe("en");
  });
  it("advances with each published post this week", () => {
    const posts = [rec("2026-12-01"), rec("2026-12-02")];
    expect(pickLanguage([...rotation], posts.slice(0, 1), "2026-12-02")).toBe("tr");
    expect(pickLanguage([...rotation], posts, "2026-12-03")).toBe("en");
  });
  it("wraps around and ignores unpublished records", () => {
    const posts = [rec("2026-11-30"), rec("2026-12-01"), rec("2026-12-02"), rec("2026-12-03", { status: "publishing" })];
    expect(pickLanguage([...rotation], posts, "2026-12-04")).toBe("en");
  });
});
