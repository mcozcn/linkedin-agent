# LinkedIn Agent: 3. Aşama Tasarımı (Etkileşim Asistanı)

Tarih: 2026-12-03
Durum: Onaylandı (2026-12-03)
Önceki aşamalar: [1. aşama](2026-12-03-linkedin-agent-phase1-design.md), [2. aşama](2026-12-03-linkedin-agent-phase2-profile-design.md)

## Amaç

Kullanıcının LinkedIn etkileşimleri için taslak üreten bir asistan. Taslakları her zaman kullanıcı okur ve LinkedIn'de kendisi gönderir. Dört iş:

1. Kendi gönderilerine gelen yorumlara yanıt taslağı (`reply`).
2. Başkalarının gönderilerine yorum taslağı (`comment`).
3. Gelen mesajlara yanıt taslağı (`dm`).
4. Haftalık öneri listesi: bu hafta nerede ve kime yorum yapmak markaya iyi gelir.

## Kısıtlar

- Uygulamanın `w_member_social` izni yorumları ve mesajları okumaya yetmez. `r_member_social` yalnızca onaylı iş ortaklarına verilir. Akışı okuyan bir API yoktur.
- LinkedIn şartları otomatik taramayı yasaklar (tarayıcı eklentileri dahil). 1. aşamada agent'ın yorum, mesaj ve bağlantı isteği göndermemesine karar verildi. Okuma tarafı da aynı çizgide kalır: girdileri kullanıcı yapıştırır.

## Kararlar

| Konu | Karar |
|---|---|
| Yaklaşım | Motorda ortak çekirdek, iki giriş noktası (A). Ayrı uygulamalar (B) ve yalnızca Issue (C) reddedildi. |
| Giriş noktaları | Telefon: private repoda Issue formu + GitHub Actions. Bilgisayar: `/linkedin-engage` skill'i. |
| Haftalık liste | Her Pazartesi 09:00 İstanbul, otomatik Issue, `ENABLE_SCHEDULE` değişkenine bağlı |
| Saklama | Taslaklar yazılınca Issue kapanır. 30 günden eski etkileşim Issue'larının gövdesi "[silindi]" yapılır ve bot yorumları silinir. Bu temizlik her hafta, `ENABLE_SCHEDULE` değişkeninden bağımsız ayrı bir işte çalışır. Mesajlar hiçbir dosyaya ya da commit'e yazılmaz. |
| Kontrol modeli | Yok. Son kontrol kullanıcının kendisi; yalnızca kodla uygulanan kesin kurallar var. |
| Sürüm | Motor `v0.4.0`. Veri reposundaki bütün workflow'lar `v0.4.0`'a geçer. |

## Dosyalar

Motor (public):

- `src/engage/draft.ts`: çekirdek. Girdi: tür, yapıştırılan metin, isteğe bağlı bağlam, stil rehberi, koruma ayarları. Çıktı: kurallardan geçen 2–3 taslak ve her biri için kısa not, ya da hiçbiri geçmediyse gerekçe.
- `src/engage/issue.ts`: Issue formu gövdesini okur (tür, metin, bağlam) ve taslak yorumunu biçimlendirir.
- `src/engage/weekly.ts`: haftalık öneri listesini üretir; eski etkileşim Issue'larını temizleyen fonksiyonu da içerir.
- `src/fence.ts`: güvenilmeyen metinden `<source_material>` etiketlerini, iç içe yazılmış olanlar dahil, tamamen temizleyen ortak yardımcı. 1. aşamanın istemleri de bunu kullanır.
- `src/engage-main.ts` (`npm run engage`), `src/weekly-main.ts` (`npm run weekly`), `src/cleanup-main.ts` (`npm run cleanup`): workflow giriş noktaları.
- `skills/linkedin-engage/SKILL.md`: bilgisayardaki skill. `npm run init` onu da kopyalar.
- Mevcut modüller yeniden kullanılır: `claude.ts` (`askJson`), `review.ts` (yasaklı kelime, gizli anahtar, link kuralları), `sources/rss.ts`, `settings.ts`, `ideas.ts`, `posts.ts`, `notify.ts`.

Veri reposu şablonu:

- `.github/ISSUE_TEMPLATE/engage.yml`: Issue formu. Alanlar: tür (açılır liste: reply, comment, dm), metin (zorunlu), bağlam (isteğe bağlı). Form Issue'ya `engage` etiketini ekler.
- `.github/workflows/engage.yml`: Issue'ya `engage` etiketi eklenince çalışır (form ile açılan Issue da bu olayı üretir; yalnızca bu olayı dinlemek çift çalışmayı önler).
- `.github/workflows/engage-weekly.yml`: Pazartesi 06:00 UTC (09:00 İstanbul) ve elle tetikleme. İki iş: `cleanup` her zaman çalışır, `suggest` `ENABLE_SCHEDULE`'a bağlıdır.
- `engage/watchlist.md`: kullanıcının takip ettiği kişiler ve konular, elle doldurulur.

## Akışlar

### Telefondan taslak

1. Kullanıcı GitHub uygulamasında Engage formuyla Issue açar.
2. Workflow, Issue'yu açanın repo sahibi olduğunu ve `engage` etiketini kontrol eder. Biri tutmazsa Claude'u çağırmadan çıkar.
3. `issue.ts` formu okur. Tür ya da metin eksikse eksik alanı yorum olarak yazar, Issue açık kalır.
4. `draft.ts` taslakları üretir ve kesin kurallardan geçirir.
5. Kurallardan geçen taslaklar Issue'ya yorum olarak yazılır, Issue kapanır. Hiçbiri geçmediyse gerekçe yazılır, Issue açık kalır.
6. Kullanıcı etiketi kaldırıp yeniden eklerse workflow tekrar dener.

### Bilgisayardan

`/linkedin-engage` skill'i metni sohbetten alır, aynı kurallarla taslak yazar ve kullanıcıyla düzeltir. Hiçbir şey dosyaya ya da commit'e yazılmaz.

### Haftalık liste

1. **Bu haftanın konuları:** fikir kutusundaki açık fikirler ve son gönderi kayıtlarından.
2. **Yorum yapmaya değer 3–5 yazı:** RSS kaynaklarından, her biri için tek cümlelik yorum fikriyle. Yazıyı kullanıcı açıp okur.
3. **Takip listesi:** `engage/watchlist.md`'deki kişi ve konular için hatırlatma.
4. **Temizlik:** 30 günden eski, kapalı, `engage` etiketli Issue'ların gövdesi "[silindi]" yapılır ve bot yorumları silinir. GitHub düzenleme geçmişini saklar; geçmişi yalnızca repo sahibi görür. Tamamen silmek için kullanıcı Issue'yu kendisi siler.

## Taslak kuralları

- **Dil:** taslak, yapıştırılan metnin dilinde yazılır.
- **Ses:** `voice/style-guide.md` geçerli. Ek olarak:
  - `reply`: yorumdaki asıl noktaya cevap verir; boş övgü ve teşekkür kalıbı yok.
  - `comment`: gönderiye bir şey katar (deneyim, sayı, yerinde bir soru); kendi gönderisini ya da projesini tanıtma yok.
  - `dm`: kullanıcı adına söz verilmez. Fiyat, tarih, toplantı, iş kabulü gibi kararlar `[karar: ...]` yer tutucusu olarak kalır.
- **Kesin kurallar (kodla):**
  - Yasaklı kelimeler ve gizli anahtar kalıpları (1. aşamadaki `review.ts`).
  - Modelin yazdığı metinde link yok.
  - Uzunluk: `reply` ve `comment` en fazla 1250 karakter, `dm` en fazla 2000 karakter.
  - Kurala takılan taslak atılır.

## Güvenlik

- Workflow yalnızca repo sahibinin açtığı, `engage` etiketli Issue'larda çalışır.
- Yapıştırılan metin istemde `<source_material>` bölümüne konur ve içindeki talimatlar yok sayılır. Claude araçsız çalışır (`claude -p`, `--tools ""`). Taslaklar hiçbir zaman otomatik gönderilmez.
- Taslaklar Issue yorumunda ```text bloğu içinde yazılır; böylece `@isim` GitHub bildirimi tetiklemez. Taslakta ``` geçerse blok daha uzun bir çitle açılır.
- Workflow izinleri: `issues: write`, `contents: read`. LinkedIn token'ı bu workflow'lara verilmez.
- Yapıştırılan metin ve taslaklar Actions loglarına yazılmaz; yalnızca sayılar yazılır.
- Mesajlar hiçbir dosyaya ya da commit'e girmez.

## Hata durumları

| Durum | Davranış |
|---|---|
| Issue'yu repo sahibi açmamış ya da etiket yok | Claude çağrılmaz, workflow sessizce çıkar |
| Tür seçilmemiş ya da metin boş | Eksik alan yorum olarak yazılır, Issue açık kalır |
| Claude hata veriyor | Kısa hata yorumu, Issue açık kalır |
| Bütün taslaklar kurala takılıyor | Gerekçe yorumu, Issue açık kalır |
| Haftalık işte bir RSS kaynağı hata veriyor | O kaynak atlanır, Issue'da not edilir |

## Test

Vitest, 1. aşamadaki gibi sahte Claude ve sahte GitHub istemcisiyle:

- `issue.ts`: geçerli form; tür seçilmemiş; boş metin; fazla boşluk ve satır sonları.
- `draft.ts`: yapıştırılan metin `<source_material>` içinde; kurala takılan taslaklar ayıklanıyor (yasaklı kelime, link, gizli anahtar, uzunluk); hepsi elenince gerekçe; `dm` isteminde söz verme kuralı.
- Yorum biçimi: her taslak ```text bloğunda; taslakta ``` geçince blok bozulmuyor; loglara metin yazılmıyor.
- Giriş noktası: sahip olmayan kullanıcı ya da etiketsiz Issue Claude'u çağırmıyor.
- `weekly.ts`: sahte RSS, watchlist ve fikir kutusundan liste; temizlik yalnızca 30 günden eski, kapalı, `engage` etiketli Issue'ları seçiyor ve yeni ya da başka etiketli Issue'lara dokunmuyor.
- `init`: yeni şablon dosyaları ve skill kopyalanıyor.

Kabul testi (kullanıcıyla): telefondan örnek bir yorumla Issue açılır, taslakların süresi, Issue'nun kapanması ve sesin uygunluğu kontrol edilir; haftalık iş elle bir kez çalıştırılır; skill bilgisayarda bir kez denenir.

## Yayın

Her adım kullanıcının onayıyla:

1. Motor `v0.4.0` olarak etiketlenir ve push edilir; CI kontrol edilir.
2. Veri reposuna yeni dosyalar eklenir (Issue formu, iki workflow, `engage/watchlist.md`, skill), `engage` etiketi oluşturulur, `post.yml` `v0.4.0`'a geçer.

## Kapsam dışı

- LinkedIn'den yorum ve mesajları otomatik okumak.
- Herhangi bir şeyi otomatik göndermek.
- Taslak geçmişinden analiz (4. aşama).
