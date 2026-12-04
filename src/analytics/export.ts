import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import type { MetricsBatch, MetricsRow, MetricsSource, PendingBatch } from "./source.js";
import { readXlsx } from "./xlsx.js";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** The header is row 1 in the verified Turkish export; a few more rows are searched in case another language adds a note row. */
const HEADER_SEARCH_ROWS = 5;

type CountField = "membersReached" | "reactions" | "comments" | "reposts" | "engagements" | "saves" | "sends";
type Field = "url" | "publishedOn" | "impressions" | CountField;

// Turkish names: verified against a real export (Dec 2026). English names: best guesses, NOT verified against a real export.
const ALIASES: Record<Field, string[]> = {
  url: ["Gönderi URL’si", "Post URL"],
  publishedOn: ["Gönderi Yayınlanma Tarihi", "Post publish date"],
  impressions: ["Gösterim sayısı", "Impressions"],
  membersReached: ["Erişilen üyelerin sayısı", "Members reached"],
  reactions: ["Reaksiyonlar", "Reactions"],
  comments: ["Yorumlar", "Comments"],
  reposts: ["Yeniden paylaşımlar", "Reposts"],
  engagements: ["Etkileşimler", "Engagements"],
  saves: ["Kaydetmeler", "Saves"],
  sends: ["Gönderimler", "Sends"],
};

const BREAKDOWN: CountField[] = ["reactions", "comments", "reposts"];
const OPTIONAL_COUNTS: CountField[] = ["membersReached", "reactions", "comments", "reposts", "engagements", "saves", "sends"];

/** The export's format is not the one this parser knows. `missing` names the columns it could not find. */
export class ExportFormatError extends Error {
  constructor(readonly missing: string[]) {
    super(`The export does not have the per-post columns. Missing: ${missing.join(", ")}`);
    this.name = "ExportFormatError";
  }
}

function label(field: Field): string {
  const [tr, en] = ALIASES[field];
  return `${en} (${tr})`;
}

function normalizeHeader(s: string): string {
  return s.normalize("NFC").replace(/[‘’ʼ`´]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
}

const NORMALIZED = Object.fromEntries(
  Object.entries(ALIASES).map(([field, names]) => [field, names.map(normalizeHeader)]),
) as Record<Field, string[]>;

function mapHeader(row: string[]): Partial<Record<Field, number>> {
  const columns: Partial<Record<Field, number>> = {};
  row.forEach((cell, i) => {
    const h = normalizeHeader(cell);
    for (const field of Object.keys(NORMALIZED) as Field[]) {
      if (columns[field] === undefined && NORMALIZED[field].includes(h)) columns[field] = i;
    }
  });
  return columns;
}

function missingFields(columns: Partial<Record<Field, number>>): string[] {
  const missing = (["url", "publishedOn", "impressions"] as Field[]).filter((f) => columns[f] === undefined).map(label);
  const hasBreakdown = BREAKDOWN.every((f) => columns[f] !== undefined);
  if (!hasBreakdown && columns.engagements === undefined) {
    const gaps = BREAKDOWN.filter((f) => columns[f] === undefined).map(label);
    missing.push(`${gaps.join(", ")} (or ${label("engagements")})`);
  }
  return missing;
}

/** A whole number written as "1240", "1.240", "1,240" or "1 240"; null for anything else. */
export function parseCount(raw: string): number | null {
  const s = raw.replace(/[\s ]/g, "");
  if (/^\d+$/.test(s)) return Number(s);
  if (/^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(s)) return Number(s.replace(/[.,]/g, ""));
  return null;
}

function isoDate(y: string, m: string, d: string): string | null {
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  const iso = date.toISOString().slice(0, 10);
  return date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d) ? iso : null;
}

/** DD.MM.YYYY (Turkish export, verified), M/D/YYYY or YYYY-MM-DD (best effort) to YYYY-MM-DD; null otherwise. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (m) return isoDate(m[3], m[2], m[1]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return isoDate(m[3], m[1], m[2]);
  m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(s);
  if (m) return isoDate(m[1], m[2], m[3]);
  return null;
}

/** The numeric post id in a LinkedIn post URL or urn: ...-share-<id>-..., ...-ugcPost-<id>-..., urn:li:activity:<id>. */
export function postIdFromUrl(url: string): string | null {
  return /(?:share|ugcPost|activity)[-:](\d{10,25})(?!\d)/.exec(url)?.[1] ?? null;
}

/**
 * The export's end date from a name like AggregateAnalytics_<Name>_2025-12-05_2026-12-04.xlsx (also with a browser's
 * copy suffix such as " (1)"), else `fallback`.
 */
export function measuredOnFromFileName(fileName: string, fallback: string): string {
  const m = /_(\d{4})-(\d{2})-(\d{2})(?: ?\(\d+\))?\.xlsx$/i.exec(fileName);
  return (m && isoDate(m[1], m[2], m[3])) ?? fallback;
}

type Candidate = { rows: string[][]; headerAt: number; columns: Partial<Record<Field, number>>; missing: string[] };

/**
 * Whether header `a` looks more like the per-post table than `b`. A complete header beats an incomplete one; then the
 * header with more known columns wins, then the one with fewer missing, then the one with the full reaction, comment
 * and repost breakdown. A "top posts" sheet with side-by-side URL/date/engagements and URL/date/impressions tables is
 * complete too, but has far fewer known columns than the per-post sheet. On a full tie the earlier sheet stays.
 */
function better(a: Candidate, b: Candidate): boolean {
  const key = (c: Candidate) => [
    c.missing.length === 0 ? 1 : 0,
    Object.keys(c.columns).length,
    -c.missing.length,
    BREAKDOWN.every((f) => c.columns[f] !== undefined) ? 1 : 0,
  ];
  const [ka, kb] = [key(a), key(b)];
  const i = ka.findIndex((v, j) => v !== kb[j]);
  return i !== -1 && ka[i] > kb[i];
}

/**
 * Reads the per-post sheet of a LinkedIn analytics export. The sheet is found by its header row, not its name,
 * because sheet names follow the user's LinkedIn language. Other sheets (followers, demographics) are never returned.
 */
export function parseExport(data: Uint8Array, fileName: string, today: string): MetricsBatch {
  let best: Candidate | null = null;
  for (const sheet of readXlsx(data)) {
    for (let r = 0; r < Math.min(HEADER_SEARCH_ROWS, sheet.rows.length); r++) {
      const columns = mapHeader(sheet.rows[r]);
      const candidate = { rows: sheet.rows, headerAt: r, columns, missing: missingFields(columns) };
      if (!best || better(candidate, best)) best = candidate;
    }
  }
  if (!best || best.missing.length) throw new ExportFormatError(best?.missing ?? missingFields({}));

  const { columns } = best;
  const cell = (row: string[], f: Field) => (columns[f] === undefined ? "" : (row[columns[f]!] ?? ""));
  const rows: MetricsRow[] = [];
  let skippedRows = 0;
  for (const row of best.rows.slice(best.headerAt + 1)) {
    if (row.every((c) => !c)) continue;
    const url = cell(row, "url");
    const postId = postIdFromUrl(url);
    const impressions = parseCount(cell(row, "impressions"));
    if (!postId || impressions === null) {
      skippedRows++;
      continue;
    }
    const out: MetricsRow = { postId, url, publishedOn: parseDate(cell(row, "publishedOn")), impressions };
    for (const f of OPTIONAL_COUNTS) {
      const n = parseCount(cell(row, f));
      if (n !== null) out[f] = n;
    }
    rows.push(out);
  }
  return { measuredOn: measuredOnFromFileName(fileName, today), rows, skippedRows };
}

/** The export files the user named, in the given order. Files are only read into memory: never copied, moved or deleted. */
export function createExportSource(paths: string[]): MetricsSource {
  return {
    async pending(today) {
      return paths.map((path): PendingBatch => {
        const name = basename(path);
        return {
          label: name,
          async load() {
            if ((await stat(path)).size > MAX_FILE_BYTES) throw new Error(`${name} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`);
            return parseExport(new Uint8Array(await readFile(path)), name, today);
          },
        };
      });
    },
  };
}
