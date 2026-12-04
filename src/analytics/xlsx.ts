import { XMLParser } from "fast-xml-parser";
import { strFromU8, unzipSync } from "fflate";

/** One worksheet as rows of cell text. rows[r][c] is "" for an empty cell. */
export interface SheetRows {
  path: string;
  rows: string[][];
}

const MAX_UNZIPPED_BYTES = 50 * 1024 * 1024;
const ARRAY_TAGS = new Set(["si", "r", "row", "c"]);
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  isArray: (name, _jPath, _isLeaf, isAttribute) => !isAttribute && ARRAY_TAGS.has(name),
});

type Node = Record<string, unknown>;

function text(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (v && typeof v === "object" && "#text" in v) return String((v as Node)["#text"]);
  return "";
}

function richText(si: Node): string {
  if (si.t !== undefined) return text(si.t);
  return ((si.r as Node[] | undefined) ?? []).map((run) => text(run.t)).join("");
}

function columnIndex(ref: string | undefined, fallback: number): number {
  const letters = /^([A-Z]+)\d+$/.exec(ref ?? "")?.[1];
  if (!letters) return fallback;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

const SHEET_PATH = /^xl\/worksheets\/sheet(\d+)\.xml$/;

/** Reads every worksheet of an .xlsx file as plain text cells. Formulas, styles and dates as serial numbers are not interpreted. */
export function readXlsx(data: Uint8Array): SheetRows[] {
  let total = 0;
  const files = unzipSync(data, {
    filter: (f) => {
      const wanted = f.name === "xl/sharedStrings.xml" || SHEET_PATH.test(f.name);
      if (wanted) total += f.originalSize;
      if (total > MAX_UNZIPPED_BYTES) throw new Error("The workbook is too large to read");
      return wanted;
    },
  });

  const sst = files["xl/sharedStrings.xml"] ? (parser.parse(strFromU8(files["xl/sharedStrings.xml"])) as Node).sst as Node | undefined : undefined;
  const shared = ((sst?.si as Node[] | undefined) ?? []).map(richText);

  const sheets = Object.keys(files)
    .filter((name) => SHEET_PATH.test(name))
    .sort((a, b) => Number(SHEET_PATH.exec(a)![1]) - Number(SHEET_PATH.exec(b)![1]));

  return sheets.map((path) => {
    const ws = (parser.parse(strFromU8(files[path])) as Node).worksheet as Node | undefined;
    const sheetData = ws?.sheetData;
    const rowNodes = sheetData && typeof sheetData === "object" ? (((sheetData as Node).row as Node[] | undefined) ?? []) : [];
    const rows: string[][] = [];
    rowNodes.forEach((row, i) => {
      const r = Number(row["@_r"] ?? i + 1) - 1;
      const cells: string[] = [];
      ((row.c as Node[] | undefined) ?? []).forEach((c, j) => {
        const col = columnIndex(c["@_r"] as string | undefined, j);
        const type = c["@_t"];
        const value = type === "s" ? (shared[Number(text(c.v))] ?? "") : type === "inlineStr" ? richText((c.is as Node | undefined) ?? {}) : text(c.v);
        cells[col] = value.trim();
      });
      rows[r] = Array.from(cells, (v) => v ?? "");
    });
    return { path, rows: Array.from(rows, (r) => r ?? []) };
  });
}
