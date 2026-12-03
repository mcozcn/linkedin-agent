# LinkedIn Agent: 2. Aşama Tasarımı (Profil Optimizasyonu)

Tarih: 2026-12-03
Durum: Taslak, kullanıcı onayı bekliyor
Önceki aşama: [1. aşama tasarımı](2026-12-03-linkedin-agent-phase1-design.md)

## Amaç

Kullanıcının LinkedIn profilini analiz edip yeniden yazan etkileşimli bir Claude Code skill'i: `/linkedin-profile`. Profil, gönderilerle aynı kişisel markayı anlatmalı: AI araçlarıyla çalışan geliştiricilere yönelik, yazılım geliştirme ve yapay zeka.

## Kısıt

LinkedIn API'si bireysel geliştiricilere profil alanlarını okuma ya da yazma izni vermez. Uygulamanın `openid profile` kapsamı yalnızca ad ve fotoğrafı verir. Bu yüzden:

- Mevcut profil, kullanıcının LinkedIn'den indirdiği profil PDF'inden okunur ("Daha fazla > PDF olarak kaydet").
- Üretilen metinleri LinkedIn'e kullanıcı elle yapıştırır.

## Kararlar

| Konu | Karar |
|---|---|
| Yaklaşım | Tek etkileşimli skill (A). Aylık otomatik kontrol (B) ve etkileşimsiz komut (C) reddedildi. |
| Girdi | Profil PDF'i, `profile/input/` altında, git'e girmez |
| Bölümler | Başlık, Hakkında, Deneyimler, Yetenekler, Projeler. Öne Çıkanlar (Featured) kapsam dışı. |
| Dil | İngilizce ana profil ve Türkçe ikinci dil profili; iki tam metin seti |
| Kanıt kaynakları | `~/Documents/GitHub` altındaki yerel projeler, public GitHub repoları, `voice/style-guide.md`. Gönderi kayıtları kullanılmaz. |
| Motor kodu | TypeScript mantığı eklenmez; yalnızca `init` skill listesi, şablon `.gitignore` ve dokümanlar değişir |
| Sürüm | Motor `v0.3.0`. Veri reposunun workflow'u `v0.2.1`'de kalır, çünkü paylaşım hattı değişmez. |

## Dosyalar

Motor (public, `mcozcn/linkedin-agent`):

- `skills/linkedin-profile/SKILL.md`: yeni skill.
- `src/init.ts`: `SKILLS` listesine `linkedin-profile` eklenir.
- `tests/init.test.ts`: yeni skill'in ve `.gitignore` satırının kopyalandığını doğrular.
- `template/.gitignore`: `profile/input/` satırı.
- `README.md`, `SETUP.md`: skill tanıtılır, SETUP'a isteğe bağlı bir adım eklenir.

Veri reposu (private), skill'in ürettikleri:

- `profile/en.md`: İngilizce profil metinleri, bölüm bölüm, yapıştırılmaya hazır.
- `profile/tr.md`: Türkçe ikinci dil profili için aynı yapı.
- `profile/audit.md`: değerlendirme, her iddianın kaynağı, adı geçebilecek işveren ve müşteri listesi.
- `profile/input/`: kullanıcının koyduğu PDF; git'e girmez.

Kullanıcının mevcut veri reposuna skill dosyası ve `.gitignore` satırı bir kerelik elle eklenir.

## Akış

### Oluşturma modu

`profile/en.md` yoksa çalışır.

1. **Girdileri topla.**
   - `profile/input/` altındaki PDF'i ve `voice/style-guide.md`'yi oku.
   - `~/Documents/GitHub` altındaki projeleri bir alt ajana taratır: README, spec ve plan dokümanları, son 6 ayın commit'leri. Alt ajan yalnızca özet bir kanıt listesi döndürür.
   - `gh repo list` ile public repoları listele.
2. **Kısa görüşme.** Sorular tek tek ve seçenekli sorulur:
   - Profilin amacı: iş arama, serbest çalışma, kişisel marka, danışmanlık.
   - Ziyaretçi profili okuduktan sonra ne yapmalı (takip, mesaj, repoya bakma)?
   - Hangi işveren, müşteri ve private proje adları profilde açıkça geçebilir?
3. **Değerlendir.** Mevcut profili aşağıdaki listeyle değerlendirip `audit.md`'ye yaz.
4. **Taslak yaz.**
   - Başlık için 3, Hakkında için 2 seçenek sunulur; kullanıcı seçer.
   - Ardından deneyimler, yetenekler ve projeler yazılır.
   - Önce İngilizce yazılır. Türkçe metin çeviri değil, aynı içeriğin doğal Türkçe halidir.
5. **Düzelt.** Kullanıcının geri bildirimiyle iki-üç tur.
6. **Kaydet.** Dosyaları göster, onay al, `profile: create` mesajıyla commit et. Push etmeden önce sor.
7. **Yapıştırma rehberi.** Hangi metnin LinkedIn'de hangi alana gideceğini sırayla listele. İkinci dil profilinin nasıl ekleneceğini de anlat.

### Güncelleme modu

`profile/en.md` varsa çalışır.

1. Mevcut `en.md`, `tr.md` ve `audit.md`'yi oku. İzin verilen adlar listesini `audit.md`'den al, görüşmede tekrar sorma.
2. Projeleri ve public repoları yeniden tara. Son güncellemeden bu yana yeni olanları bul.
3. Yalnızca eskiyen bölümler için değişiklik öner, farkı göster, onay al.
4. `profile: <kısa açıklama>` mesajıyla commit et. Push etmeden önce sor.

## Değerlendirme listesi

Her madde "iyi", "geliştirilmeli" ya da "eksik" olarak işaretlenir ve kısa bir gerekçe yazılır. Toplam puan verilmez.

- **Başlık** (en fazla 220 karakter): Unvanın ötesinde ne yaptığını ve kime yaptığını söyler. Aramada çıkacak anahtar kelimeler içerir.
- **Hakkında** (en fazla 2600 karakter):
  - "Daha fazla gör"den önce görünen ilk 2–3 satır tek başına okuru yakalar.
  - En az iki somut kanıt içerir (bir proje, bir sayı).
  - Okura bir sonraki adımı söyler.
- **Deneyimler** (pozisyon açıklaması en fazla 2000 karakter):
  - Her pozisyonda sonucu öne alan 2–4 madde.
  - Mümkünse sayı.
  - Teknolojiler tek satırda.
  - Gizli bilgi yok.
- **Yetenekler:** En üstteki 3–5 yetenek başlıkla ve gönderi konularıyla örtüşür. Eskimiş yetenekler çıkarılır.
- **Projeler** (açıklama en fazla 2000 karakter): Public repolar (linkedin-agent, finducosmos, macscr, stoner) için ne olduğu, sonucu, linki. Profilde link serbesttir.
- **Tutarlılık:** Başlık, Hakkında ve gönderi konuları aynı hikayeyi anlatır. İngilizce ve Türkçe profil aynı içeriği taşır.
- **Elle kontrol:** Fotoğraf, kapak görseli, özel profil linki, Creator mode. Metin üretilmez, yalnızca öneri yazılır.

## Yazım kuralları

- **Kanıtsız iddia yok.** Her sayı ve sonuç taranan kaynaklardan gelir. `audit.md`'de her iddianın yanında kaynağı (proje ve dosya ya da commit) yazılır. Kaynağı olmayan sayı yazılmaz; gerekirse kullanıcıya sorulur.
- **Ses:** `voice/style-guide.md` kullanılır. Birinci tekil şahıs, somut, sakin. "Passionate", "results-driven", "guru" gibi klişeler yok. Emoji madde işareti yok.
- **Mahremiyet:** Private proje, işveren ve müşteri adları yalnızca görüşmede izin verilenlerle sınırlı. Diğerleri tarif edilir ("bir restoran POS sistemi").
- **Uzunluk:** Skill her alanın karakter sayısını sayar ve sınırı aşan bölümü kaydetmeden önce kısaltır. Sınırlar yazım anındaki LinkedIn değerleridir; LinkedIn yapıştırırken uyarı verirse skill o bölümü kısaltır.
- **Türkçe:** Stil rehberinin Türkçe kuralları geçerli. Teknik terimler İngilizce kalır, kesme işaretiyle ek alır.

## Gizlilik

- PDF `profile/input/` altında kalır, git'e girmez. Telefon ve e-posta hiçbir dosyaya kopyalanmaz.
- Proje taramasını yapan alt ajan `.env` ve kimlik bilgisi dosyalarını açmaz, gizli ayrıntıları çıktıya taşımaz.
- Metinler yalnızca private veri reposuna yazılır. Her push öncesi kullanıcıya sorulur.

## Hata durumları

| Durum | Davranış |
|---|---|
| PDF yok ya da okunamıyor (taranmış görüntü) | Söyler; PDF'i yeniden indirmeyi ya da bölümleri sohbete yapıştırmayı önerir |
| `~/Documents/GitHub` yok ya da bir proje okunamıyor | O kaynak atlanır, `audit.md`'ye not düşülür |
| `gh` oturumu kapalı | Public repolar atlanır; Projeler yalnızca yerel projelerden yazılır ve kullanıcıya söylenir |
| Kullanıcı hiçbir taslağı beğenmiyor | Neyin eksik olduğunu sorar, farklı yönde yeni seçenekler sunar |
| Bir alan karakter sınırını aşıyor | Kaydetmeden önce kısaltılır |

## Test

- `tests/init.test.ts`: `npm run init` sonrasında `.claude/skills/linkedin-profile/SKILL.md` dosyasının var olduğunu ve `.gitignore`'un `profile/input/` satırını içerdiğini doğrular.
- Skill sohbet ederek çalıştığı için otomatik test edilmez. Kabul testi, kullanıcının kendi profiliyle yapılan ilk gerçek kullanımdır. Kontrol edilecekler:
  1. `audit.md`'deki her iddianın bir kaynağı var.
  2. Her alan karakter sınırı içinde.
  3. İzin verilmeyen hiçbir ad metinlerde geçmiyor.
  4. Türkçe metin doğal okunuyor.

## Kapsam dışı

- LinkedIn'e otomatik yazma (API izin vermiyor).
- Öne Çıkanlar (Featured) bölümü.
- Gönderi kayıtlarından kanıt toplama.
- Profilin eskiyip eskimediğini düzenli kontrol eden zamanlanmış görev (gerekirse 4. aşamada).
