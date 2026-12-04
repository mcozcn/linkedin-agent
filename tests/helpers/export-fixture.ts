import { buildXlsx, type Cell } from "./xlsx.js";

/** The per-post header of a Turkish LinkedIn export, in order. Values below are made up. */
export const TR_HEADER = [
  "Gönderi URL’si",
  "Gönderi Yayınlanma Tarihi",
  "Gönderi türü",
  "Gösterim sayısı",
  "Gösterimler (ağ içi)",
  "Gösterimler (ağ dışı)",
  "Erişilen üyelerin sayısı",
  "Kazanılan takipçiler",
  "Profil görüntüleyenler",
  "Reaksiyonlar",
  "Yorumlar",
  "Yeniden paylaşımlar",
  "Kaydetmeler",
  "Gönderimler",
  "Özel düğme etkileşimi sayısı",
];

/** One made-up post row in TR_HEADER order. */
export function trRow(p: { url: string; date: string; impressions: string; reactions: string; comments: string; reposts: string; reached?: string; saves?: string }): Cell[] {
  return [p.url, p.date, "Metin", p.impressions, "0", "0", p.reached ?? "0", "0", "0", p.reactions, p.comments, p.reposts, p.saves ?? "0", "0", "0"];
}

/** A synthetic export shaped like the real Turkish one: summary and follower sheets first, then the per-post sheet. Every cell is a string. */
export function trExport(rows?: Cell[][]): Uint8Array {
  const postRows = rows ?? [
    trRow({ url: "https://www.linkedin.com/posts/jane_first-post-share-7000000000000000001-AbCd", date: "02.11.2026", impressions: "1.240", reactions: "30", comments: "5", reposts: "2", reached: "800", saves: "1" }),
    trRow({ url: "https://www.linkedin.com/posts/jane_second-post-ugcPost-7000000000000000002-Xy-Z", date: "20.11.2026", impressions: "300", reactions: "6", comments: "0", reposts: "0", reached: "210" }),
    trRow({ url: "", date: "21.11.2026", impressions: "10", reactions: "0", comments: "0", reposts: "0" }),
  ];
  return buildXlsx([
    { name: "KEŞİF", rows: [["Genel bakış"], ["Gösterimler", "1540"]] },
    { name: "ETKİLEŞİM", rows: [["Tarih", "Gösterim sayısı", "Etkileşimler"], ["02.11.2026", "100", "4"]] },
    { name: "EN SON GÖNDERİLER", rows: [TR_HEADER, ...postRows] },
    { name: "TAKİPÇİLER", rows: [["Toplam takipçi", "123"]] },
    { name: "KİTLE DEMOGRAFİSİ", rows: [["En iyi demografi", "Değer", "Yüzde"], ["Şehir", "Istanbul", "%42"]] },
  ]);
}
