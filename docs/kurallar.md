# DentClub Klinik Paneli: Değişiklikler ve Kurallar

Son güncelleme: 8 Aralık 2026

---

## 1. Tasarım dili

### Yazı tipi
- Her yerde **Inter Display**, ağırlık 300–400. Kalın yazı yok.
- Harf aralığı -0.01em. Sayfa başlıkları 26px, büyük rakamlar 28–32px / 300.
- Serif yazı sadece logoda. Hasta adları dahil başka hiçbir yerde serif yok.

### Aydınlık tema (varsayılan, pudra)
| Kullanım | Renk |
|---|---|
| Zemin | `#F5F4F3` |
| Kart | `#FFFFFF`, radius 18px, çok hafif gölge |
| Metin / ikincil | `#362F37` / `#8A7F87` |
| Erik | `#5E3F6B` |
| Pudra | `#DDB3BC` (yazıda `#A9707F`) |
| Yeşil / lavanta | `#7FA99B` / `#B9A0C6` |
| Degrade | `#DDB3BC` → `#5E3F6B` |

### Koyu tema (pudra, mor tonlu zemin yok)
| Kullanım | Renk |
|---|---|
| Zemin | `#1A1919` |
| Kart / ara yüzey / kenarlık | `#252323` / `#2E2B2B` / `#332F2F` |
| Metin / ikincil | `#F2EDEA` / `#A8A09C` |
| Vurgular | krem `#E6DED9`, nötr `#8F8784`, yeşil `#5CC08A` |
| Degrade | `#E6BFC7` → `#8E6577` |
| Mesai dışı alan | `#1C1B1B` |

### Genel renk kuralları
- Ana buton, aktif menü, seçili sekme ve seçili gün düz dolgu (aydınlıkta erik, koyuda krem). Pembe ve ışıltılı degrade kullanılmaz (DENT-56).
- Randevu durumları: Planlandı gri, Onaylandı mor, Geldi amber, Odada mavi, Tamamlandı yeşil, Gelmedi/İptal kırmızı (`--st-*`). Rozette renkli nokta + %18 zemin.
- Turuncu ve sarı hiçbir yerde yok. Saf siyah yok.
- "Gelmedi/İptal" daha koyu bir gül kırmızısı. Koyu temada ikinci hekim rengi lavanta.

---

## 2. Bileşenler

### Sol menü (açılır-kapanır)
- **Açık:** Logo, "DENTCLUB" yazısı, ikon ve yazı. Aktif menü düz hap, altta kullanıcı kartı.
- **Kapalı:** 40px yuvarlak ikon butonları, aktif olan düz dolgu. Üstte logo, altta avatar. Üzerine gelince tooltip çıkar.
- Aç/kapa için buton ya da ⌘B (Windows'ta Ctrl+B). Seçim hatırlanır.
- Tablette kapalı açılır. Mobilde (700px altı) alt çubuk ve "Menü" düğmesi var.

### Badge'ler
- Hap şeklinde, 24px yükseklikte, yazı ortalı. Zemin kendi renginin %12'si.
- Hasta adının altındaki yaş ve telefon nötr, durum kendi renginde, KVKK yeşil.
- Tıbbi uyarılar adın yanında "⚠ 3 uyarı" badge'i olarak durur.

### Hasta adları
- Renkli ya da altı çizili değil. Tıklanabilir olduğu, üzerine gelince açılan hafif zeminden anlaşılır.

### Hasta detayı: drawer
- Sağdan açılan geniş drawer. Hastalar, Takvim, Tedavi Planları ve Genel Bakış'tan aynı drawer açılır.
- Kapanınca kullanıcı açtığı ekranda kalır. Esc ve dışarı tıklama ile kapanır. URL'de `?hasta=id` olur.

### Form elemanları
- Select, input, tarih ve arama kutuları ortak bileşen. Tarayıcının varsayılan görünümü yok, radius 12px.
- Odak durumunda yumuşak halka çıkar. Koyu temada koyu zemin üstüne koyu yazı yok.

### Genel Bakış
- Hızlı işlem butonları: Randevu ekle, Hasta kaydı, Ödeme al, Reçete yaz, Takvim.
- Uyarılar büyük kutu yerine ince şerit. Doluluk halkası degrade.
- Dolu ünit mavi (Odada) tonlu kartta gösterilir.

### Grafikler
- Ana seri erik, altında hafif dolgu. Karşılaştırma serisi kesik çizgi.
- Grafik: ızgaralı eksen, sütun = toplam, koyu iç kısım = tamamlanan; renkler `--ch-1..5`. Halkalar ve çubuklar yuvarlak uçlu.

---

## 3. Takvim

### Görünümler
- Gün, Hafta ve Ay görünümü.
- Aylık ızgarada her günde randevu sayısı ve hekim noktaları var. Bir güne tıklayınca Gün görünümü açılır.
- Sadece tıklanan gün çerçeveli. Bugün sadece nokta ve "Bugün" yazısıyla belli.

### Seçim alanları
- Her seçim components/ui `Select` ile yapılır (yerel select listesi kullanılmaz). Liste kart zemininde, grup başlıklı, seçili satırda tik.

### Randevu bloğu
- Zemin ve sol çizgi hekim renginde (doc-N, alttaki hekim tonları). Durum yalnız sağ üstteki noktanın renginde (st-* : Planlandı gri, Onaylandı mor, Geldi amber, Odada mavi, Tamamlandı yeşil, Gelmedi/İptal kırmızı).

### Mesai dışı
- Analiz formu (s.13) mesaiye uyumlu randevu istiyor.
- Mesai dışı saatler düz soluk zeminle gösterilir, taralı değil.
- Mesai dışı randevu onayla kabul edilir, onaylayan kişi erişim loguna yazılır.
- **Not:** Bersu ve Nazlı için 09:00–18:00 saatleri formda yok, varsayıldı. Kliniğe teyit edilecek.

### Sürükle-bırak
- Randevu 15 dakikalık aralıklarla taşınır. Alt kenarından sürükleyerek süre uzatılıp kısaltılır.
- Bırakınca onay penceresi çıkar. Hafta görünümünde hekim değişmez.
- Mobilde ve klavyede uzun basınca "Taşı" seçeneği çıkar. Drawer'daki randevuda da "Taşı" düğmesi var.
- Yeni hekime bildirim gider.

### API değişiklikleri
- `PATCH /appointments/:id` eklendi (saat, gün, hekim, süre).
- Hafta ve ay için tarih aralığıyla listeleme eklendi. Erişim loguna tek satır yazılır.
- Migration `0013_mesaj_saati.sql` eklendi (iki sütun). API başlatılmadan önce `pnpm --filter @dentclub/api db:migrate` çalıştırılmalı.
- Test sonuçları: API 112, web 33, shared 19 test geçti.

---

## 4. İş kuralları

### Çakışma
- Aynı hekim ya da aynı ünit için aynı saatte iki kayıt olamaz, sunucu reddeder.
- Acil hasta dolu saate alınamaz, ama boş bir hekime ya da ünite alınabilir.
- Mesai dışı onayla kabul edilir.

### Randevu taşıma ve hasta mesajları
- **Gün ya da saat değişince:** Durum "Planlandı"ya döner, eski onay bağlantısı iptal olur.
- **Hastaya daha önce mesaj gittiyse:** "Randevunuz … olarak değişti" mesajı ve yeni bağlantı gider.
- **Mesaj gitmediyse:** Hatırlatma normal zamanında yeni saatle gider. Yakın saatte üst üste ikinci mesaj gönderilmez.
- **Sadece süre değişirse:** Hiçbir şey değişmez.
- **Sadece hekim değişirse:** Durum ve bağlantı aynı kalır, mesaj gitmez.
- **Mesaj gecikmesi:** Değişiklik mesajı 10 dakika bekletilir. Bu sürede tekrar taşınırsa sadece son saat için tek mesaj gider. Eski saate geri taşınırsa mesaj gitmez.
- Hasta, randevunun eski saatini onaylamışsa ve randevu o saate geri taşınırsa durum tekrar "Onaylandı" olur.
- Mesaj metni Ayarlar > Mesajlar'da "Randevu saati değişince" olayından düzenlenir.
- **Bilinen sınır:** Yeni saat 10 dakikalık bekleme bitmeden gelirse hastaya mesaj gitmez. Böyle durumlarda hasta aranmalıdır.

### Hastaya giden mesajlar
- Hiçbir mesajda **fiyat** yok (analiz formu s.40).
- Hiçbir mesajda **hekim adı** yok, sadece gün, saat ve klinik adı var. Gece hekimi gizli tutuluyor. Bu kural randevu mesajları, onay sayfası ve reçete SMS'i için geçerli.
- `{hekim}` değişkeni kaldırıldı. İçinde "Dt.", "Dr." ya da hekim adı olan şablonlar gönderilmez.

### Veri aktarımı
- Çakışan satırlar da eklenir. Sonda "Şu kayıtlar çakışıyor" listesi çıkar (ekranda ilk 200 satır).
- Dosyada ünit sütunu olmadığı için sadece hekim çakışmasına bakılır.

---

### Stok, cihaz ve sterilizasyon (DENT-18)
- Yetki `stok:yaz` (yönetici, hekim, asistan). Bildirimler yönetici ve asistanlara gider.
- Malzeme kartında minimum seviye; seviyede ya da altında "Az" ve sipariş listesine girer (önerilen = minimumun 2 katına tamamla). Bildirim bir kez gider, stok yükselince yenilenir. SKT'si geçen lot kullanılabilir adete sayılmaz.
- İmplant ve greft (lot izlenen malzeme): girişte lot ya da seri no ve SKT zorunlu; seri numaralı üründe adet 1; SKT geçmiş ürün stoğa alınamaz.
- Seansta seçilen ya da okutulan seri/lot/barkod stokta tek bir lota uyuyorsa 1 adet düşer, hareket hastaya bağlanır. SKT geçmiş ya da stokta olmayan lotla seans kaydedilmez.
- Sayım/imha gerekçeyle girilir; stok eksiye düşmez. Hareketler silinmez.
- ÜTS izleme: seri, lot, barkod ya da ÜTS no ile aranınca giriş ve hangi hastaya kullanıldığı görünür.
- Cihaz: kalibrasyon/bakım periyodu (ay). "Yapıldı" kaydı sonraki tarihi hesaplar. 14 gün kala ve geçince bildirim (her vade için bir kez). SKT için 60 gün.
- Otoklav çevrimi: çevrim no (otoklav başına tekil), program, sıcaklık, süre, setler, sonuç ve fiş fotoğrafı. Başarısız çevrim anında bildirilir.

## 5. Ekranların rolleri

| | Genel Bakış | Raporlar |
|---|---|---|
| Zaman | Bugün | Hafta, ay, 3 ay, seçilen dönem |
| Amaç | Günü yönetmek, aksiyon almak | Gidişatı görmek |
| Kim | Herkes | Hekimler (asistan görmez) |

**Raporlar içeriği (planlandı):**
- Randevu ve doluluk, gelmeme oranı seyri.
- Hasta kaynağı, teklif kabul oranı ve red nedenleri.
- Yarım kalan tedaviler ve operasyon uyarıları.
- Dışa aktarma.

**Raporlar kuralları:**
- Ciro ve hakediş ilk sürümde yok. Formda "şimdilik yok" olarak işaretli.
- Hekimler birbirinin rakamlarını görebilir (form 14.3).
- Genel Bakış'taki haftalık grafikler Raporlar ekranına taşınacak.

---

## 6. Sonraya bırakılanlar

### Online randevu
1. **Uygulama ve API tarafı:**
   - Talep `ONAY_BEKLIYOR` durumuyla düşer, saat 2 saatliğine tutulur.
   - "Onay bekleyenler" listesinde onay ve red yapılır.
   - Bildirim gider.
   - 24 saat önce hatırlatma gider, hasta tek dokunuşla onaylar ya da erteler. Boşalan saat bekleme listesindeki hastaya önerilir.
   - Çift onay ve çakışma koruması olur.
2. **Web sitesi:** Formda web'den online randevu isteniyor. Hekim adı gösterilmez, KVKK onayı alınır.
3. **WhatsApp'tan randevu ve personelin WhatsApp'tan onay vermesi formda yok.** Kliniğe sorulmadan yapılmayacak.

### Kliniğe sorulacaklar
- Hekim çalışma saatleri ve günleri.
- Gece hekiminin hangi ekranlarda, kime görüneceği.
- Online randevuda onay adımı istenip istenmediği.

---

## 7. Kurulum

- **Gereksinimler:** Node.js 22+, pnpm 10, PostgreSQL 16+.
- **Kurulum adımları:**
  ```bash
  pnpm install
  pnpm --filter ./packages/shared build
  pnpm --filter @dentclub/api db:migrate
  pnpm --filter @dentclub/api db:seed
  pnpm dev
  ```
- **Adresler:** Web `localhost:3000`, API `localhost:4000/api`.
- **`.env` (repoya gönderilmez):** `DATABASE_URL`, `JWT_SECRET` (en az 32 karakter), `SEED_DOCTORS`, `SEED_DOCTOR_PASSWORD`.
- **Vite ayarı:** `@dentclub/shared` geliştirme modunda `packages/shared/src/index.ts`'ten okunur.
- **Migration'lar:** 0000–0014 arası 15 migration var (0014_stok: DENT-18). Yeni API başlatılmadan önce `db:migrate` çalıştırılmalı.

---

## 8. Teslim (8 Aralık 2026)

- **PR:** [#6](https://github.com/beyzanuroguz-detay/dentclub-app/pull/6) main'e birleştirildi. Önceki görevlerin hepsi (DENT-35 → DENT-17) de main'de.
- **Testler:** Temiz test veritabanında API 112/112, web 33/33, shared 19/19 geçti. Typecheck, lint ve build sorunsuz.
- **Test düzeltmeleri:**
  - `notifications.spec.ts` sabit tarih ve saatle çalışıyor.
  - `recall.spec.ts` seed verisine bağlı değil ve gece yarısında bozulmuyor.
  - `turbo.json` test ortam değişkenlerini geçiriyor.
- **Açık konular:**
  - GitHub CI çalışmıyor, hesap ayarları kontrol edilecek.
  - Testlerin yalnız `_test` veritabanında çalışmasını sağlayan önlem ayrı bir PR ile eklenecek.
  - Gerçek cihazlarda test yapılacak.
  - Hekim mesai saatleri ve gece hekiminin görünürlüğü kliniğe sorulacak.
