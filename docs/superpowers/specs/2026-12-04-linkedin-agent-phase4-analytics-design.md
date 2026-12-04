# LinkedIn Agent: 4. Aşama Tasarımı (Analitik ve Strateji)

Tarih: 2026-12-04
Durum: Onaylandı (2026-12-04)
Önceki aşamalar: [1. aşama](2026-12-03-linkedin-agent-phase1-design.md), [2. aşama](2026-12-03-linkedin-agent-phase2-profile-design.md), [3. aşama](2026-12-03-linkedin-agent-phase3-engage-design.md)

## Amaç

Gönderilerin performansını (gösterim, etkileşim) toplayıp hangi konu, dil, gün ve kaynağın işe yaradığını gösteren raporlar üretmek, ve bu bilgiyi konu seçimine bir ipucu olarak geri vermek.

## Kısıt

Gönderi istatistiklerini veren `r_member_postAnalytics` izni (`/memberCreatorPostAnalytics`), LinkedIn'in onayla verdiği Community Management API ürününe bağlıdır. Bireysel bir başvurunun onaylanıp onaylanmayacağı ve süresi belli değildir. Bu yüzden veri, kullanıcının LinkedIn analiz sayfasından dışa aktardığı Excel'den alınır. Kaynak bir arayüzün arkasında durur; API onayı gelirse ikinci bir kaynak eklenir.

## Kararlar

| Konu | Karar |
|---|---|
| Veri kaynağı | Şimdilik LinkedIn analiz dışa aktarımı (Excel); API sonra, onay gelirse |
| Yaklaşım | Motorda analiz modülü + iki workflow (A). Yalnızca skill (B) reddedildi: konu seçimine geri besleme yapamaz. |
| Geri besleme | Rapor + konu seçimine kısa performans özeti (ipucu, kural değil). Gün, saat ve dil sırası değişmez; raporda öneri olarak yazılır. |
| Sıklık | Excel her yüklendiğinde kısa not; her ayın ilk Pazartesi'si ayrıntılı rapor |
| Sayıların kaynağı | Bütün sayıları kod hesaplar; Claude yalnızca yorum yazar ve yeni sayı uyduramaz |
| Ham dosya | Hiçbir zaman GitHub'a çıkmaz: kullanıcının bilgisayarında yerel bir komutla okunur, repoya yalnızca `metrics.json` gider (git geçmişinde demografi kalmasın diye) |
| Bağımlılık | Excel okumak için bir kütüphane eklenir (Node'da yerleşik yolu yok) |
| Sürüm | Motor `v0.5.0`; veri reposundaki bütün workflow'lar `v0.5.0`'a geçer |

## Dosyalar

Motor (public):

- `src/analytics/source.ts`: veri kaynağı arayüzü. Şimdilik tek uygulama: Excel dışa aktarımı.
- `src/analytics/export.ts`: dışa aktarımı okur; her satırdan gönderi linki, tarih, gösterim ve etkileşim sayılarını çıkarır.
- `src/analytics/store.ts`: satırları `posts/` kayıtlarıyla gönderi linkindeki URN üzerinden eşleştirir, `analytics/metrics.json`'a tarihli ölçüm olarak ekler. Eşleşmeyen satırlar "agent dışı" olarak ayrı tutulur.
- `src/analytics/stats.ts`: saf hesaplama.
- `src/analytics/report.ts`: kısa not ve aylık rapor.
- `src/ingest-main.ts` (`npm run ingest`), `src/report-main.ts` (`npm run report`): workflow giriş noktaları.
- `src/select.ts` (mevcut): konu seçimine performans özeti girdisi; seçim çıktısına 1–2 konu etiketi.
- `src/posts.ts` / gönderi kaydı (mevcut): konu etiketleri (`topicTags`) alanı. Etiketi olmayan eski kayıtlar "etiketsiz" grubuna girer.

Veri reposu şablonu:

- `analytics/metrics.json`: biriken ölçümler (ilk ingest oluşturur).
- `.github/workflows/analytics-report.yml`: her ayın ilk Pazartesi'si 06:00 UTC (09:00 İstanbul) ve elle tetikleme; zamanlanmış çalışma `ENABLE_SCHEDULE`'a bağlı.

## Akış

1. Kullanıcı LinkedIn'de analiz sayfasından masaüstünde dışa aktarır.
2. Bilgisayarında, motor klasöründe `npm run ingest -- <dosya.xlsx>` çalıştırır (veri reposunun yolu `DATA_DIR` ile ya da varsayılan `../linkedin-data`). Komut dosyayı okur, eşleştirir, `metrics.json`'u günceller, yalnızca bu dosyayı commit edip push eder. Excel'e dokunmaz; kullanıcı isterse kendisi siler.
3. Son yüklemeden bu yana ölçülen gönderiler için kısa bir not Issue'su açar.
4. Ayın ilk Pazartesi'si aylık rapor Issue'su açılır.

## Hesaplama kuralları

- Etkileşim oranı = (tepki + yorum + paylaşım) / gösterim. Dışa aktarım kırılım vermiyorsa verdiği etkileşim toplamı kullanılır.
- Her gönderi için yayından en az 7 gün sonraki ilk ölçüm kullanılır. Daha yeni gönderiler "henüz erken" diye gösterilir, ortalamalara girmez.
- Gruplar: konu kaynağı (fikir kutusu, GitHub, RSS), dil (EN, TR), haftanın günü, konu etiketi.
- Her grup son 8 haftanın genel ortalamasına göre yüzde olarak verilir.
- 3'ten az gönderisi olan grup "veri az" diye işaretlenir; önerilerde ve konu seçimi özetinde kullanılmaz.
- Bir grup ancak ortalamadan en az %25 saparsa "iyi" ya da "zayıf" sayılır.
- Aynı dışa aktarım ikinci kez yüklenirse veri çift sayılmaz (aynı gönderi + aynı ölçüm tarihi bir kez tutulur).

## Kısa not (her ingest sonrası)

Son yüklemeden bu yana yeni ölçümü olan gönderiler için: gösterim, etkileşim oranı, son 8 haftanın ortalamasıyla karşılaştırma; 7 günden yeni olanlar için "henüz erken". Hiçbir satır eşleşmediyse bunu söyler.

## Aylık rapor

1. Özet: gönderi sayısı, toplam gösterim, ortalama etkileşim oranı, önceki aya göre değişim.
2. En iyi ve en zayıf 3 gönderi: link, konu, sayılar.
3. Gruplar tablosu (kaynak, dil, gün, konu etiketi), "veri az" işaretleriyle.
4. "Ne öğrendik, neyi deneyelim": Claude'un yazdığı en fazla 5 madde; her madde tablodaki bir sayıya dayanır.
5. Öneriler (gün, dil sırası gibi): yalnızca öneri, otomatik uygulanmaz.

Ay içinde öneri için yeterli veri yoksa rapor yine açılır, bunu söyler ve yalnızca tabloları gösterir.

## Konu seçimine geri besleme

En fazla 3 satırlık özet; yalnızca yeterli verisi olan ve ortalamadan %25'ten fazla sapan gruplardan. Konu seçen modele "ipucu, kesin kural değil; çeşitliliği koru" talimatıyla verilir. Veri yoksa bu girdi eklenmez.

## Güvenlik ve gizlilik

- Ham Excel takipçi demografisi gibi bilgiler içerir; hiçbir zaman GitHub'a çıkmaz ve komut ona dokunmaz (silmez, kopyalamaz). `metrics.json`'a yalnızca gönderi başına sayılar yazılır.
- Gerçek bir dışa aktarım dosyası hiçbir repoya girmez. Testler aynı yapıda, uydurma sayılarla üretilmiş sahte bir dosya kullanır.
- Claude'un yorumundaki her sayı kodun verdiği sayılarla karşılaştırılır; uymayan sayı içeren madde atılır. Link ve gizli anahtar kuralları uygulanır.
- Dışa aktarımdan gelen metinler (gönderi başlığı gibi) güvenilmez kabul edilir: istemde `<source_material>` içinde, Issue'da `plainLine` ile.
- Ingest yerelde kullanıcının kendi git ve `gh` oturumuyla çalışır; not Issue'su `gh` ile açılır. Rapor workflow'u: `contents: read`, `issues: write`. LinkedIn token'ı verilmez.

## Hata durumları

| Durum | Davranış |
|---|---|
| Excel okunamıyor ya da biçim değişmiş | Komut bulunamayan sütunları terminale yazar ve hatayla çıkar; `metrics.json`'a dokunulmaz, commit ve Issue yok |
| Hiç satır eşleşmiyor | Not Issue'sunda söylenir (ör. yanlış tarih aralığı) |
| Ay içinde yeterli veri yok | Rapor "öneri için veri yetersiz" der, yalnızca tabloları gösterir |
| Push'u repo sahibi yapmamış | Workflow çalışmaz |

## Test

Uygulamanın ilk adımı: kullanıcının verdiği gerçek dışa aktarımla biçim (sayfa adları, sütun başlıkları, tarih ve sayı biçimleri) belirlenir; sahte test dosyası buna göre üretilir. Vitest, sahte istemcilerle:

- `export.ts`: sahte dosyadan satır okuma; eksik sütunun adını veren hata; TR/EN sayı ve tarih biçimleri (1.240 / 1,240).
- `store.ts`: URN ile eşleştirme; agent dışı gönderiler; aynı dosya iki kez yüklenince çift sayılmama; tarih sırası.
- `stats.ts`: 7 gün kuralı; gruplama; "veri az" ve %25 eşiği; önceki aya göre değişim; boş veri.
- `report.ts`: tablolar; uydurma sayılı maddenin atılması; link ve Markdown temizliği; "veri yetersiz" durumu.
- Konu seçimi: özet yalnızca yeterli veride girer; etiketler kayda yazılır; etiketsiz eski kayıtlar.
- Şablon: rapor workflow'u, yetkileri, `ENABLE_SCHEDULE`'a bağlılık, LinkedIn token'ı yok; ingest için workflow yok.

Kabul testi (kullanıcıyla): gerçek bir Excel ile `npm run ingest` yerelde çalıştırılır; not Issue'su ve push edilen `metrics.json` kontrol edilir, repoda Excel olmadığı doğrulanır. Aylık rapor elle bir kez çalıştırılır; az veride "öneri için veri yetersiz" demesi beklenir.

## Yayın

Her adım kullanıcının onayıyla: motor `v0.5.0` olarak etiketlenir ve push edilir, CI kontrol edilir; veri reposuna rapor workflow'u eklenir, bütün workflow'lar `v0.5.0`'a geçer.

## Kapsam dışı

- API kaynağı (onay gelince ayrı iş).
- Gün, saat ya da dil sırasının otomatik değişmesi.
- Takipçi demografisi analizi.
- Görsel grafikler (rapor Markdown tablolarıyla).
