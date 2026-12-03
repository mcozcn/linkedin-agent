import { XMLParser } from "fast-xml-parser";
import type { Candidate } from "../types.js";

export interface FeedItem {
  title: string;
  link: string;
  summary: string;
  published: Date | null;
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", textNodeName: "#text" });

function toArray<T>(x: T | T[] | undefined | null): T[] {
  if (x === undefined || x === null) return [];
  return Array.isArray(x) ? x : [x];
}

function text(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  if (v && typeof v === "object" && "#text" in v) return String((v as Record<string, unknown>)["#text"]).trim();
  return "";
}

function parseDate(s: string): Date | null {
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

function atomLink(link: unknown): string {
  const links = toArray(link as Record<string, string> | Record<string, string>[]);
  const alt = links.find((l) => !l["@_rel"] || l["@_rel"] === "alternate") ?? links[0];
  return alt?.["@_href"] ?? "";
}

function isAbsoluteHttpUrl(s: string): boolean {
  try {
    const { protocol } = new URL(s);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export function parseFeed(xml: string): FeedItem[] {
  const doc = parser.parse(xml);
  const rssItems = toArray(doc?.rss?.channel?.item).map((i: Record<string, unknown>) => ({
    title: text(i.title),
    link: text(i.link),
    summary: text(i.description),
    published: parseDate(text(i.pubDate)),
  }));
  const atomItems = toArray(doc?.feed?.entry).map((e: Record<string, unknown>) => ({
    title: text(e.title),
    link: atomLink(e.link),
    summary: text(e.summary) || text(e.content),
    published: parseDate(text(e.published) || text(e.updated)),
  }));
  return [...rssItems, ...atomItems].filter((i) => i.title && isAbsoluteHttpUrl(i.link));
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export async function fetchRssCandidates(
  urls: string[],
  opts: { now: Date; lookbackDays?: number; perFeed?: number; fetchFn?: typeof fetch },
): Promise<{ candidates: Candidate[]; errors: string[] }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const cutoff = opts.now.getTime() - (opts.lookbackDays ?? 7) * 86_400_000;
  const candidates: Candidate[] = [];
  const errors: string[] = [];
  for (const url of urls) {
    try {
      const res = await fetchFn(url, { headers: { "User-Agent": "linkedin-agent/0.1" }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) {
        errors.push(`${url}: HTTP ${res.status}`);
        continue;
      }
      const fresh = parseFeed(await res.text())
        .filter((i): i is FeedItem & { published: Date } => i.published !== null && i.published.getTime() >= cutoff)
        .sort((a, b) => b.published.getTime() - a.published.getTime())
        .slice(0, opts.perFeed ?? 5);
      for (const i of fresh) {
        candidates.push({ id: `rss:${i.link}`, kind: "rss", title: i.title, detail: stripHtml(i.summary).slice(0, 800), url: i.link });
      }
    } catch (err) {
      errors.push(`${url}: ${(err as Error).message}`);
    }
  }
  return { candidates, errors };
}
