import { describe, it, expect } from "vitest";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createExportSource,
  ExportFormatError,
  measuredOnFromFileName,
  parseCount,
  parseDate,
  parseExport,
  postIdFromUrl,
} from "../src/analytics/export.js";
import { buildXlsx } from "./helpers/xlsx.js";
import { TR_HEADER, trExport, trRow } from "./helpers/export-fixture.js";

const FILE = "AggregateAnalytics_Jane_Doe_2025-12-05_2026-12-04.xlsx";

describe("value parsing", () => {
  it("reads whole numbers in Turkish and English formats", () => {
    expect(parseCount("77")).toBe(77);
    expect(parseCount("1.240")).toBe(1240);
    expect(parseCount("1,240")).toBe(1240);
    expect(parseCount("1 240")).toBe(1240);
    expect(parseCount("1.240.000")).toBe(1240000);
    for (const bad of ["", "-", "%42", "1,24", "1.240,5", "abc"]) expect(parseCount(bad), bad).toBeNull();
  });

  it("reads DD.MM.YYYY, M/D/YYYY and ISO dates and rejects impossible ones", () => {
    expect(parseDate("03.12.2026")).toBe("2026-12-03");
    expect(parseDate("12/3/2026")).toBe("2026-12-03");
    expect(parseDate("2026-12-03")).toBe("2026-12-03");
    expect(parseDate("2026-12-03T10:00:00Z")).toBe("2026-12-03");
    expect(parseDate("31.02.2026")).toBeNull();
    expect(parseDate("yesterday")).toBeNull();
  });

  it("finds the post id after share-, ugcPost- or activity", () => {
    expect(postIdFromUrl("https://www.linkedin.com/posts/jane_some-title-share-7000000000000000001-AbCd")).toBe("7000000000000000001");
    expect(postIdFromUrl("https://www.linkedin.com/posts/jane_some-title-ugcPost-7000000000000000002-Xy-Z")).toBe("7000000000000000002");
    expect(postIdFromUrl("https://www.linkedin.com/feed/update/urn:li:activity:7000000000000000003/")).toBe("7000000000000000003");
    expect(postIdFromUrl("https://example.test/no-id")).toBeNull();
  });

  it("takes the measured date from the export's file name, else today", () => {
    expect(measuredOnFromFileName(FILE, "2026-12-10")).toBe("2026-12-04");
    expect(measuredOnFromFileName("export.xlsx", "2026-12-10")).toBe("2026-12-10");
    expect(measuredOnFromFileName("AggregateAnalytics_Jane_Doe_2025-12-05_2026-12-04 (1).xlsx", "2026-12-10")).toBe("2026-12-04");
    expect(measuredOnFromFileName("AggregateAnalytics_Jane_Doe_2025-12-05_2026-12-04(2).xlsx", "2026-12-10")).toBe("2026-12-04");
  });
});

describe("parseExport", () => {
  it("reads the per-post sheet of a Turkish export and ignores the other sheets", () => {
    const batch = parseExport(trExport(), FILE, "2026-12-10");
    expect(batch.measuredOn).toBe("2026-12-04");
    expect(batch.skippedRows).toBe(1);
    expect(batch.rows).toEqual([
      {
        postId: "7000000000000000001",
        url: "https://www.linkedin.com/posts/jane_first-post-share-7000000000000000001-AbCd",
        publishedOn: "2026-11-02",
        impressions: 1240,
        membersReached: 800,
        reactions: 30,
        comments: 5,
        reposts: 2,
        saves: 1,
        sends: 0,
      },
      {
        postId: "7000000000000000002",
        url: "https://www.linkedin.com/posts/jane_second-post-ugcPost-7000000000000000002-Xy-Z",
        publishedOn: "2026-11-20",
        impressions: 300,
        membersReached: 210,
        reactions: 6,
        comments: 0,
        reposts: 0,
        saves: 0,
        sends: 0,
      },
    ]);
  });

  it("reads an English header (unverified names) with a total instead of a breakdown", () => {
    const data = buildXlsx([
      {
        name: "LATEST POSTS",
        rows: [
          ["Note: data for the selected range"],
          ["Post URL", "Post publish date", "Post type", "Impressions", "Engagements"],
          ["https://www.linkedin.com/posts/jane_x-share-7000000000000000009-Ab", "11/2/2026", "Text", "1,240", 40],
        ],
      },
    ]);
    expect(parseExport(data, "export.xlsx", "2026-12-10").rows).toEqual([
      { postId: "7000000000000000009", url: "https://www.linkedin.com/posts/jane_x-share-7000000000000000009-Ab", publishedOn: "2026-11-02", impressions: 1240, engagements: 40 },
    ]);
  });

  it("prefers the per-post sheet over an earlier top-posts sheet with side-by-side tables", () => {
    const url = (n: number) => `https://www.linkedin.com/posts/jane_x-share-700000000000000000${n}-Ab`;
    const decoy = {
      name: "ÖNE ÇIKAN GÖNDERİLER",
      rows: [
        ["En iyi gönderiler, 05.12.2025 - 04.12.2026"],
        ["Gönderi URL’si", "Gönderi Yayınlanma Tarihi", "Etkileşimler", "", "Gönderi URL’si", "Gönderi Yayınlanma Tarihi", "Gösterim sayısı"],
        [url(8), "03.11.2026", "99", "", url(8), "03.11.2026", "5000"],
      ],
    };
    const perPost = {
      name: "EN SON GÖNDERİLER",
      rows: [TR_HEADER, trRow({ url: url(1), date: "02.11.2026", impressions: "1.240", reactions: "30", comments: "5", reposts: "2" })],
    };
    const batch = parseExport(buildXlsx([decoy, perPost]), FILE, "2026-12-10");
    expect(batch.rows).toEqual([expect.objectContaining({ postId: "7000000000000000001", impressions: 1240, reactions: 30, comments: 5, reposts: 2 })]);
  });

  it("names the missing columns when the format is unknown", () => {
    const header = TR_HEADER.filter((h) => h !== "Gösterim sayısı" && h !== "Yorumlar");
    const data = buildXlsx([{ name: "EN SON GÖNDERİLER", rows: [header] }]);
    try {
      parseExport(data, FILE, "2026-12-10");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ExportFormatError);
      expect((err as ExportFormatError).missing).toEqual([
        "Impressions (Gösterim sayısı)",
        "Comments (Yorumlar) (or Engagements (Etkileşimler))",
      ]);
      expect((err as Error).message).toContain("Missing: Impressions (Gösterim sayısı)");
    }
  });

  it("names every required column when no sheet looks like the per-post sheet", () => {
    const data = buildXlsx([{ name: "TAKİPÇİLER", rows: [["Tarih", "Yeni takipçiler"], ["01.12.2026", "3"]] }]);
    expect(() => parseExport(data, FILE, "2026-12-10")).toThrow("Missing: Post URL (Gönderi URL’si), Post publish date (Gönderi Yayınlanma Tarihi), Impressions (Gösterim sayısı)");
  });
});

describe("createExportSource", () => {
  it("loads the named files in order and leaves them where they are", async () => {
    const dir = await mkdtemp(join(tmpdir(), "la-src-"));
    await writeFile(join(dir, FILE), trExport());
    await writeFile(join(dir, "second.xlsx"), trExport());

    const pending = await createExportSource([join(dir, FILE), join(dir, "second.xlsx")]).pending("2026-12-10");
    expect(pending.map((p) => p.label)).toEqual([FILE, "second.xlsx"]);
    expect(await pending[0].load()).toMatchObject({ measuredOn: "2026-12-04", skippedRows: 1 });
    expect((await pending[1].load()).measuredOn).toBe("2026-12-10");
    expect((await readdir(dir)).sort()).toEqual([FILE, "second.xlsx"].sort());
  });

  it("fails on load, not on listing, when a file does not exist", async () => {
    const dir = await mkdtemp(join(tmpdir(), "la-src-"));
    const [p] = await createExportSource([join(dir, "missing.xlsx")]).pending("2026-12-10");
    await expect(p.load()).rejects.toThrow("ENOENT");
  });
});
