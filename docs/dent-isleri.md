# DENT işleri → commit'ler

Jira'da "Tamam" durumundaki her işin kodu `main`'de. Kendi commit'i olmayan üst işler (epic) alt işleri üzerinden gelir.

| İş | Başlık | Commit / alt işler |
|---|---|---|
| DENT-1 | Altyapı ve proje iskeleti | alt işler: DENT-25, DENT-26, DENT-27, DENT-28, DENT-29 |
| DENT-2 | Netleştirme: yetki matrisi ve açık sorular | alt işler: DENT-12, DENT-40; Yetki matrisi koda `packages/shared/src/roles.ts` olarak girdi. |
| DENT-3 | UI/UX tasarım ve wireframe | alt işler: DENT-35, DENT-37, DENT-43, DENT-46 |
| DENT-4 | Ortak ekranlar: giriş, pano, bildirim, hasta arama, oda ekranı | alt işler: DENT-30, DENT-31, DENT-36, DENT-49 |
| DENT-5 | M01 Randevu ve takvim | alt işler: DENT-32, DENT-33, DENT-34 |
| DENT-6 | M02 Hasta kabul ve kayıt | alt işler: DENT-38, DENT-39 |
| DENT-7 | M03 Anamnez ve kritik uyarılar | alt işler: DENT-41, DENT-42 |
| DENT-8 | M04 Muayene, FDI diş şeması ve görüntüleme | alt işler: DENT-44, DENT-45 |
| DENT-9 | M05 Tedavi planı ve teklif | a486905 |
| DENT-10 | M06 Dijital onam | b8276a3 |
| DENT-11 | M07 Tedavi seansı | d5fc638 |
| DENT-12 | M15 Ayarlar, roller, erişim logu, veri aktarımı | 0252341 |
| DENT-13 | Hekim mobil uygulaması | 87134a0 |
| DENT-14 | M08 Reçete | 3da830c |
| DENT-15 | M09 Laboratuvar | 82d6ea4 |
| DENT-16 | M10 Ödeme ve taksit | 2918d44 |
| DENT-17 | M12 Hatırlatmalar | 4cd36fc |
| DENT-18 | M13 Stok, cihaz, sterilizasyon | 23ce1e3 |
| DENT-19 | M14 Raporlar | ab75cd3 917b1fe |
| DENT-20 | Hasta portalı ve online randevu | 6be5683 |
| DENT-22 | M11 Tahsilat, kasa, hakediş | 11a3284 |
| DENT-24 | Sadakat ve perio | 7510d66 |
| DENT-25 | Monorepo iskeleti | 119763c |
| DENT-26 | API iskeleti | 3a22590 |
| DENT-27 | Veri modeli v1 | 6ea6763 |
| DENT-28 | JWT ve RBAC | ab8d070 |
| DENT-29 | CI ve çalışma kuralları | 013fd48 |
| DENT-30 | Giriş ekranı ve kabuk | 5813fab |
| DENT-31 | Günlük pano | 5ee26fc |
| DENT-32 | Randevu API | cdf0f9f |
| DENT-33 | Takvim ekranı | 9c0df15 |
| DENT-34 | Randevu oluşturma | f2421c7 |
| DENT-35 | Marka uyarlaması | ed32688 |
| DENT-36 | Pano rapor kartları | 5c8762d |
| DENT-37 | Buzlu cam tasarım dili | 77f4316 d494a1b |
| DENT-38 | Hasta API | 2038bd8 |
| DENT-39 | Hasta ekranları | cab1ad2 |
| DENT-40 | Kullanıcı ve rol yönetimi | 4db543e |
| DENT-41 | Anamnez API | a3a3512 |
| DENT-42 | Anamnez ekranları | 89a5b1e |
| DENT-43 | Marka renkleri, takvim düzeltmeleri | 6d0b9fc |
| DENT-44 | Muayene ve görüntü API | ea1dd0c |
| DENT-45 | Muayene ekranları | 7fc193b |
| DENT-46 | Ferah tasarım dili | b7507d6 |
| DENT-47 | Tedavi planı API | DENT-9 commit'i (a486905) |
| DENT-48 | Tedavi planı ekranları | DENT-9 commit'i (a486905) |
| DENT-49 | Hasta özeti çekmecesi | e485458 |
| DENT-50 | Düzenlemeler | Ayrı DENT numarası olmayan düzeltme commit'leri (tasarım dili, sol menü, takvim, mesaj kuralları, test DB önlemi): 165eb7b, 015b850, e5719a9, 25d5472, 1d389b4, 044d894, 779e88d, 63902ba, e033154, 5366bf3, ff217c4, d897614, 0d38c43, 594dcd4. |
| DENT-51 | Responsive yerleşim | DENT-13 commit'i (87134a0) ve DENT-54…56 |
| DENT-54 | Önizleme testi düzeltmeleri | 320caf6 |
| DENT-55 | Test geri bildirimi 2 | fcdfbf2 c6bbb09 |
| DENT-56 | UI iyileştirme | 47809ee |

DENT-53: kodun `detayyazilim/DisPlan` reposuna aktarılması, README ve günlük commit kuralı.

DENT-57: bir haftalık mock veri ekleme/silme komutu (`db:mock`, `db:mock:sil`).
DENT-58: takvim bloğu hekim renginde, durum yalnız noktada.
DENT-59: ortak Select tasarıma uygun açılır liste.
DENT-61: taksit/peşinat satırından ödeme al, plan revizyonunda ödeme ve ödeme planı korunur.
DENT-64: muayene bazlı ödeme durumu (Ücret belirlenmedi / Ödeme bekleniyor / Kısmi ödeme / Ödemeler tamam), önceki muayene borcu ayrı uyarı; plan ve ödeme muayeneye bağlı (migration 0018).
DENT-65: Ödemeler sekmesi mevcut/geçmiş muayene ve genel hesap görünümleri; ödemeyi tedavilere dağıtma, avans ve sonradan mahsup (payment_allocations), kart taksiti ile klinik ödeme planı ayrımı.
