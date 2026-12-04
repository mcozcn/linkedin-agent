import { describe, it, expect } from "vitest";
import { strToU8, zipSync } from "fflate";
import { readXlsx } from "../src/analytics/xlsx.js";
import { buildXlsx } from "./helpers/xlsx.js";

describe("readXlsx", () => {
  it("reads shared-string and numeric cells of every sheet, in sheet order", () => {
    const data = buildXlsx([
      { name: "SUMMARY", rows: [["Total"], ["Impressions", "100"]] },
      { name: "POSTS", rows: [["Post URL", "Impressions"], ["https://example.test/a", "1.240"], ["https://example.test/b", 77]] },
    ]);
    const sheets = readXlsx(data);
    expect(sheets.map((s) => s.path)).toEqual(["xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]);
    expect(sheets[1].rows).toEqual([
      ["Post URL", "Impressions"],
      ["https://example.test/a", "1.240"],
      ["https://example.test/b", "77"],
    ]);
  });

  it("decodes XML entities and keeps the typographic apostrophe", () => {
    const [sheet] = readXlsx(buildXlsx([{ name: "S", rows: [["Gönderi URL’si", " a&b<c> "]] }]));
    expect(sheet.rows[0]).toEqual(["Gönderi URL’si", "a&b<c>"]);
  });

  it("handles rich text, inline strings, gaps, empty sheets and sheet10 after sheet2", () => {
    const data = zipSync({
      "xl/sharedStrings.xml": strToU8(`<sst><si><r><rPr><b/></rPr><t>Post </t></r><r><t xml:space="preserve">URL</t></r></si><si><t>Impressions</t></si></sst>`),
      "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData/></worksheet>`),
      "xl/worksheets/sheet2.xml": strToU8(
        `<worksheet><sheetData><row r="2"><c r="B2" t="s"><v>0</v></c><c r="C2" t="s"><v>1</v></c><c r="D2" t="inlineStr"><is><t>inline</t></is></c></row></sheetData></worksheet>`,
      ),
      "xl/worksheets/sheet10.xml": strToU8(`<worksheet><sheetData><row><c><v>5</v></c></row></sheetData></worksheet>`),
    });
    expect(readXlsx(data)).toEqual([
      { path: "xl/worksheets/sheet1.xml", rows: [] },
      { path: "xl/worksheets/sheet2.xml", rows: [[], ["", "Post URL", "Impressions", "inline"]] },
      { path: "xl/worksheets/sheet10.xml", rows: [["5"]] },
    ]);
  });

  it("fails on a file that is not a zip", () => {
    expect(() => readXlsx(strToU8("not a workbook"))).toThrow();
  });
});
