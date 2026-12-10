# DentClub — Claude için notlar

Her görevden önce **[docs/kurallar.md](docs/kurallar.md)** dosyasını oku; tasarım dili, bileşenler ve iş kuralları orada.

- Arayüz: yeni tasarım dili (pudra/erik, Inter Display 300–400, kalın ve serif yazı yok). Ortak form bileşenleri `apps/web/src/components/ui` (Select, DateInput, TimeInput, SearchInput); tarayıcının varsayılan form elemanı kullanılmaz.
- Hasta adı her yerde `components/PatientName` ile gösterilir; tıklayınca drawer açılır (`?hasta=id`).
- Yeni migration numarası, main'deki son migration'dan sonra devam eder; çakışan numara olmaz.
- Testler yalnız adı `_test` ile biten veritabanında çalışır (`DATABASE_URL=...dentclub_test`).
- Hastaya giden mesajlarda fiyat ve hekim adı yok. Raporlarda ciro/hakediş ilk sürümde yok.
- Her görev main'in son hâlinden ayrı branch'te yapılır ve ayrı PR açılır.
