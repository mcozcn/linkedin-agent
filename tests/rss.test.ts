import { describe, it, expect, vi } from "vitest";
import { fetchRssCandidates, parseFeed } from "../src/sources/rss.js";

const rss = `<?xml version="1.0"?><rss version="2.0"><channel><title>X</title>
<item><title>New model &amp; tools</title><link>https://ex.com/a</link><description><![CDATA[<p>Big <b>news</b></p>]]></description><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Old</title><link>https://ex.com/old</link><description>old</description><pubDate>Mon, 02 Nov 2026 10:00:00 GMT</pubDate></item>
<item><title>No date</title><link>https://ex.com/nodate</link></item>
</channel></rss>`;

const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><title>Atom post</title><link rel="alternate" href="https://ex.org/p"/><summary>Short</summary><updated>2026-12-02T08:00:00Z</updated></entry>
</feed>`;

const single = `<rss version="2.0"><channel><item><title>Only</title><link>https://ex.com/only</link><pubDate>Wed, 02 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;

describe("parseFeed", () => {
  it("parses RSS items with decoded entities", () => {
    const items = parseFeed(rss);
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ title: "New model & tools", link: "https://ex.com/a" });
    expect(items[0].summary).toContain("<b>news</b>");
    expect(items[0].published?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
    expect(items[2].published).toBeNull();
  });

  it("parses Atom entries and single-item feeds", () => {
    expect(parseFeed(atom)).toEqual([{ title: "Atom post", link: "https://ex.org/p", summary: "Short", published: new Date("2026-12-02T08:00:00Z") }]);
    expect(parseFeed(single)).toHaveLength(1);
  });

  it("drops items whose link is not an absolute http(s) URL", () => {
    const xml = `<rss><channel>
<item><title>Script</title><link>javascript:alert(1)</link></item>
<item><title>Relative</title><link>/posts/1</link></item>
<item><title>Ok</title><link>http://ex.com/ok</link></item>
</channel></rss>`;
    expect(parseFeed(xml).map((i) => i.title)).toEqual(["Ok"]);
  });
});

describe("fetchRssCandidates", () => {
  const now = new Date("2026-12-03T06:00:00Z");

  it("keeps fresh dated items, strips HTML, and isolates failing feeds", async () => {
    const f = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u === "https://ok.test/rss") return new Response(rss);
      if (u === "https://down.test/rss") return new Response("nope", { status: 503 });
      throw new Error("ENOTFOUND");
    });
    const r = await fetchRssCandidates(["https://ok.test/rss", "https://down.test/rss", "https://dns.test/rss"], { now, fetchFn: f as any });
    expect(r.candidates).toEqual([
      { id: "rss:https://ex.com/a", kind: "rss", title: "New model & tools", detail: "Big news", url: "https://ex.com/a" },
    ]);
    expect(r.errors).toEqual(["https://down.test/rss: HTTP 503", "https://dns.test/rss: ENOTFOUND"]);
  });

  it("caps items per feed, newest first", async () => {
    const items = Array.from({ length: 8 }, (_, i) => `<item><title>T${i}</title><link>https://ex.com/${i}</link><pubDate>${new Date(Date.UTC(2026, 11, 2, i)).toUTCString()}</pubDate></item>`).join("");
    const f = vi.fn(async () => new Response(`<rss><channel>${items}</channel></rss>`));
    const r = await fetchRssCandidates(["https://ok.test/rss"], { now, perFeed: 3, fetchFn: f as any });
    expect(r.candidates.map((c) => c.title)).toEqual(["T7", "T6", "T5"]);
  });
});
