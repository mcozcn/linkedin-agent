# LinkedIn Agent: 1. Aşama Tasarımı (Çekirdek ve İçerik Hattı)

Tarih: 2026-12-03
Durum: Taslak, kullanıcı onayı bekliyor

## Amaç

Geliştiricilere yönelik, yazılım geliştirme ve yapay zeka alanında kişisel marka kuran bir LinkedIn hesabını yöneten agent. 1. aşama, agent'ın haftada üç gönderiyi kendi başına üretip paylaşmasını sağlar.

Bütün proje dört aşamadan oluşur. Her aşamanın kendi spec'i ve planı olur:

1. **Çekirdek ve içerik hattı** (bu belge)
2. Profil optimizasyonu: profil metnini analiz edip yeniden yazan bir skill
3. Etkileşim asistanı: yorum yanıtı taslakları ve yorum yapmaya değer gönderi önerileri, gönderimi kullanıcı yapar
4. Analitik ve strateji: haftalık rapor, hangi konu ve saatin işe yaradığı

## Kararlar

| Konu | Karar |
|---|---|
| Hedef | Kişisel marka, hedef kitle geliştiriciler |
| Özerklik | Tam otomatik: onay beklemeden paylaşır, koruma katmanlarıyla |
| Ses | Birlikte oluşturulan stil rehberi (`/linkedin-voice`) |
| Kaynaklar | Kullanıcının GitHub çalışmaları ve Claude Code öğrenimleri, yapay zeka gündemi, fikir kutusu |
| Sıklık | Haftada 3 (Salı, Çarşamba, Perşembe 09:00 İstanbul) |
| Dil | Gönderi başına tek dil, dönüşümlü: EN, TR, EN |
| Çalışma ortamı | GitHub Actions + Claude Code skill'leri |
| Bildirim | Private veri reposunda GitHub Issue |
| Repo düzeni | Public motor reposu + private kişisel veri reposu |
| Yığın | TypeScript, tsx, Vitest, zod, Claude Code CLI (`claude -p`, araçsız; abonelik token'ı ya da API anahtarı, v0.2.0'dan beri) |

## Mimari

### İki repo

**Public `linkedin-agent` (motor):** Herkesin kullanabileceği, kişiye özel hiçbir şey içermeyen kod.

- `src/`: içerik hattı (topla, seç, yaz, kontrol et, paylaş, kaydet, bildir)
- `src/auth.ts`: LinkedIn OAuth akışı (`npm run auth`)
- `skills/linkedin-voice/`, `skills/linkedin-harvest/`: Claude Code skill'leri
- `template/`: yeni bir private veri reposunun iskeleti (örnek ayar dosyası, workflow, boş veri klasörleri)
- `npm run init -- <hedef-klasör>`: `template/` içeriğini hedef klasöre kopyalar, skill'leri `.claude/skills/` altına bağlar
- README ve SETUP rehberi

**Private veri reposu (her kullanıcının kendi reposu):**

- `agent.config.json`: takvim, dil sırası, RSS kaynakları, taranacak GitHub repoları, sızıntı kontrolünün yasaklı terimleri
- `voice/style-guide.md`: stil rehberi
- `ideas/inbox.md`: fikir kutusu
- `posts/YYYY-MM-DD.json`: her gönderinin kaydı
- `.github/workflows/post.yml`: zamanlanmış workflow
- `.claude/skills/`: motordan bağlanan skill'ler

Workflow, private repoyu ve public motoru **sabit bir sürüm etiketinden** (`v0.x`) çeker. Motoru `DATA_DIR` ile çalıştırır. Motorda yapılan bir değişiklik, kullanıcı etiketi yükseltene kadar canlı hattı etkilemez. Kayıtlar private repoya commit edilir, issue'lar private repoda açılır. Böylece kişisel verilerin hiçbiri public tarafa geçmez.

### Ayar dosyası

`agent.config.json` zod ile doğrulanır. Geçersiz ayar dosyasıyla hat hiçbir şey paylaşmadan durur ve issue açar.

```json
{
  "timezone": "Europe/Istanbul",
  "languageRotation": ["en", "tr", "en"],
  "sources": {
    "github": { "user": "<kullanıcı>", "repos": ["*"], "lookbackDays": 7 },
    "rss": ["https://hnrss.org/frontpage?points=300", "https://huggingface.co/blog/feed.xml", "https://simonwillison.net/atom/everything/"],
    "ideasFile": "ideas/inbox.md"
  },
  "guard": {
    "forbiddenTerms": ["<işyeri adı>", "<müşteri adı>"],
    "maxChars": 2200,
    "dedupeDays": 30
  }
}
```

Takvim saati, workflow dosyasındaki cron satırında tutulur (GitHub Actions bunu zorunlu kılıyor). `template/` içindeki cron: `0 6 * * 2,3,4` (09:00 İstanbul).

## İçerik hattı

Her çalıştırma şu adımları sırayla işletir:

1. **Ön kontrol.** Ayar dosyasını doğrula. Bugüne ait `posts/` kaydı varsa dur (günde en fazla bir gönderi). Token süresine bak; 7 günden az kaldıysa uyarı issue'su aç (aynı uyarı için tek issue) ve devam et. Token süresi dolduysa issue aç ve dur.
2. **Dil.** Bu haftanın kaçıncı gönderisi olduğuna bakarak `languageRotation` içinden sıradaki dili seç.
3. **Topla.** Kaynaklardan aday listesi çıkar:
   - GitHub: son `lookbackDays` günün commit mesajları ve birleşen PR başlıkları/açıklamaları
   - RSS: son 7 günün girişleri (başlık, özet, link)
   - Fikir kutusu: `[ ]` ile işaretli, işlenmemiş maddeler

   Bir kaynak hata verirse onu atla, hatayı kayda yaz, diğerleriyle devam et. Hiç aday kalmazsa paylaşmadan issue aç.
4. **Seç.** Claude, adayları özgünlük, geliştiriciye fayda ve kullanıcının uzmanlığıyla uyum açısından puanlar ve birini seçer. Son `dedupeDays` gündeki gönderilerin konuları seçime girdi olarak verilir. Fikir kutusundan gelen adaylar öncelikli tutulur, çünkü kullanıcı onlar için niyetini açıkça belirtmiştir.
5. **Yaz.** Claude, stil rehberinin ilgili dil bölümünü ve seçilen malzemeyi kullanarak taslağı yazar. Çıktı zod şemasıyla doğrulanır: `{ text, topicSummary }`. Kaynak linkini model seçmez: yalnızca RSS kaynaklı gönderilerde, adayın kendi linki metnin sonuna eklenir. GitHub linkleri private bir repoyu açığa çıkarabileceği için eklenmez.
6. **Kontrol et.** Ayrı bir Claude çağrısı (yazandan bağımsız bir istem) taslağı inceler ve `{ pass, reasons[] }` döndürür. Kontroller:
   - Bilgi doğruluğu: kaynak malzemede olmayan bir iddia var mı
   - Stil rehberine uyum
   - Yapay zeka kalıpları (klişe girişler, emoji yığını, içi boş genellemeler)
   - Sızıntı: işyeri, müşteri, iç sistem adları, gizli anahtar biçimleri
   - Uzunluk: `maxChars` sınırı

   Bunlara ek olarak, model kontrolünden bağımsız ve kesin iki kural çalışır: `forbiddenTerms` eşleşmesi (büyük-küçük harf duyarsız) ve gizli anahtar desenleri. İkisinden biri eşleşirse taslak her durumda reddedilir.

   Kontrol başarısız olursa yazma adımı, red gerekçeleriyle bir kez daha çalışır. İkinci taslak da geçemezse o gün paylaşım yapılmaz ve gerekçeleri içeren bir "atlandı" issue'su açılır.
7. **Paylaş.** Paylaşmadan önce `posts/YYYY-MM-DD.json` dosyasını `status: "publishing"` ile commit et. Ardından LinkedIn Posts API'sine (`POST /rest/posts`, yetki `w_member_social`) gönder. Ön kontrol bu kaydı gördüğü için, paylaşım sonrası bir adım çökse bile aynı gün ikinci bir paylaşım olmaz.
8. **Kaydet ve bildir.** Kaydı `status: "published"`, gönderi URN'si ve linkiyle güncelle, commit et. Fikir kutusundan gelen maddeyi `[x]` yap. Gönderi metnini ve linkini içeren bir issue açıp hemen kapat (bildirim gelir, açık issue listesi temiz kalır).

### Hata yönetimi

- LinkedIn veya Claude API hatasında otomatik tekrar deneme yok. Paylaşım isteği sunucuya ulaşmış olabilir, tekrar denemek çift gönderi riski taşır. Hata issue'ya yazılır.
- Workflow, aynı anda iki çalıştırmayı engellemek için `concurrency` grubu kullanır.
- `publishing` durumunda kalmış bir kayıt bulunursa hat durur ve kullanıcıdan LinkedIn'de kontrol etmesini isteyen bir issue açar.

### Koruma katmanları

- **Durdurma anahtarı:** Private repodaki `ENABLE_SCHEDULE` değişkeni `true` değilse zamanlanmış çalıştırma hiçbir şey yapmaz.
- **Deneme modu:** Elle tetiklenen çalıştırma varsayılan olarak `dry_run: true` gelir. Taslağı ve kontrol sonucunu iş özetine yazar, paylaşmaz, commit etmez.
- **Günlük sınır** ve **`publishing` kilidi** (yukarıda).
- **Kesin kurallar:** `forbiddenTerms` ve anahtar desenleri modelden bağımsız çalışır.

## Kimlik doğrulama

- LinkedIn Developer uygulaması: "Share on LinkedIn" ve "Sign In with OpenID Connect" ürünleri. Uygulamanın bir LinkedIn Company Page'e bağlanması gerekir; boş bir sayfa yeterlidir.
- `npm run auth` yerelde çalışır: `localhost` üzerinde bir callback sunucusu açar, tarayıcıda yetkilendirme sayfasını açar, kodu token'la değiştirir, `/v2/userinfo` ile kişi URN'sini alır. Ardından token'ı, URN'yi ve son kullanma tarihini `gh secret set` ile doğrudan private repoya kaydeder (`npm run auth -- --repo <sahip/repo>`). Token'ı ekrana yazdırmaz, diske de yazmaz.
- Token 60 gün geçerlidir. Kişisel uygulamalara yenileme token'ı verilmediği için yenileme aynı komutla elle yapılır. Son kullanma tarihi `LINKEDIN_TOKEN_EXPIRES_AT` secret'ında tutulur.
- Secret'lar (private repo): `CLAUDE_CODE_OAUTH_TOKEN` ya da `ANTHROPIC_API_KEY`, `LINKEDIN_ACCESS_TOKEN`, `LINKEDIN_PERSON_URN`, `LINKEDIN_TOKEN_EXPIRES_AT`, `GH_READ_TOKEN` (kullanıcının diğer repolarındaki, private olanlar dahil, commit ve PR'ları okumak için salt-okunur, ince ayarlı PAT). Public motor reposunu çekmek için token gerekmez.

## Skill'ler

### `/linkedin-voice`

Stil rehberini birlikte oluşturur ve günceller.

1. Kullanıcıya 8–10 soru sorar: kime yazdığı, ton, kaçındığı LinkedIn klişeleri, beğendiği 2–3 yazar, emoji ve hashtag tercihi.
2. Aynı konu için farklı tonlarda 3 örnek gönderi yazar. Kullanıcı birini seçip düzeltir. Bu tur 2–3 kez tekrarlanır.
3. `voice/style-guide.md` dosyasını EN ve TR bölümleriyle yazar: ton, yapı, yapılacaklar ve yapılmayacaklar, onaylanmış örnek gönderiler.

Güncelleme modu: Kullanıcı beğenmediği bir gönderiyi ve nedenini verir, skill rehberde ilgili kuralı ekler ya da değiştirir ve farkı gösterir.

### `/linkedin-harvest`

Yerel Claude Code oturumlarından fikir çıkarır.

1. `~/.claude/projects/*/*.jsonl` altındaki, son N gündeki (varsayılan 7) oturum kayıtlarını okur.
2. Paylaşılmaya değer öğrenimleri çıkarır: çözülen zor bir hata, keşfedilen bir teknik, karşılaştırılan iki araç.
3. Adayları kullanıcıya listeler; işyeri, müşteri ya da iç sistemlere ait olabilecek ayrıntıları işaretler.
4. Yalnızca kullanıcının onayladıklarını, gerekirse genelleştirilmiş haliyle `ideas/inbox.md` dosyasına ekler, commit edip push eder.

Otomatik hat oturum kayıtlarına hiçbir zaman erişmez, yalnızca onaylanmış fikirleri görür.

## Test

- **Birim testleri (Vitest):** dil sırası, günlük sınır ve `publishing` kilidi, tekrar eleme, fikir kutusu ayrıştırma ve işaretleme, `forbiddenTerms` ve anahtar desenleri, ayar dosyası doğrulama, token süresi hesapları.
- **Sahte nesnelerle testler:** Claude, LinkedIn, GitHub ve RSS istemcileri arayüz arkasında tutulur. Hat, sahte istemcilerle uçtan uca test edilir: başarılı paylaşım, iki kez reddedilen taslak, bir kaynağın çökmesi, LinkedIn hatası.
- **CI:** Public motor reposunda her push'ta typecheck ve testler çalışır.
- **Canlıya çıkış:** Gerçek anahtarlarla bir dry-run, ardından elle tetiklenen tek bir gerçek paylaşım. Ancak bundan sonra `ENABLE_SCHEDULE=true` yapılır.

## Kapsam dışı (1. aşama)

- Görsel ya da carousel içeren gönderiler
- Yorum yazma, mesaj gönderme, bağlantı isteği (LinkedIn kullanım şartlarına aykırı; 3. aşamada yalnızca taslak olarak ele alınacak)
- Gönderi istatistikleri (4. aşama)
- Web paneli
