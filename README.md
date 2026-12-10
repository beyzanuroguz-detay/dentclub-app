# Dentclub — Klinik Yönetim Uygulaması

Dentclub Diş Polikliniği için randevu, hasta kaydı, anamnez, diş şeması, tedavi planı, onam, seans, laboratuvar, ödeme takibi ve hatırlatmaları tek yerde toplayan web + mobil uygulama.

- Kod deposu: **detayyazilim/DisPlan** (GitHub)
- İş takibi: Jira projesi **DENT** (enigma-01.atlassian.net); hangi işin hangi commit'te olduğu: [docs/dent-isleri.md](docs/dent-isleri.md)
- Kapsam: "Dentclub Diş Polikliniği Uygulaması – Kapsam, Roller, Ekranlar ve Plan" dokümanı
- Çalışma kuralları: [CONTRIBUTING.md](CONTRIBUTING.md)

## Yapı

| Klasör | İçerik |
|---|---|
| `apps/web` | Klinik web paneli (Vite + React; `pnpm --filter @dentclub/web build:demo` örnek verili önizleme üretir) |
| `apps/api` | API (NestJS, Drizzle ORM, PostgreSQL) |
| `apps/mobile` | Mobil notları. Hekim mobil uygulaması web panelinin mobil uyumlu, kurulabilir (PWA) sürümüdür: telefondan `apps/web` adresi açılıp "Ana ekrana ekle" denir; bildirimler web push ile gelir (DENT-13). Hasta tarafı `#hasta` portalıdır (DENT-20). |
| `packages/shared` | Ortak tipler, roller ve yetki matrisi |

## Kurulum

```bash
git clone https://github.com/detayyazilim/DisPlan.git && cd DisPlan
cp apps/api/.env.example apps/api/.env   # JWT_SECRET (en az 32 karakter) ve DATABASE_URL'i doldurun; .env repoya girmez
```

Gerekenler: Node.js 22+, pnpm 10, PostgreSQL 16 (bilgisayarda kurulu ya da Docker ile).

```bash
pnpm install
# PostgreSQL: bilgisayardaki sunucuda dentclub kullanıcısı ve veritabanını açın
#   createuser -P dentclub && createdb -O dentclub dentclub
# (Docker tercih edilirse: docker compose up -d)
cp apps/api/.env.example apps/api/.env      # DATABASE_URL, JWT_SECRET ve yönetici bilgilerini düzenleyin
pnpm --filter @dentclub/api db:migrate      # tabloları oluşturur
pnpm --filter @dentclub/api db:seed         # ünitler, işlem süreleri, ilk yönetici; SEED_DOCTORS=1 ile 3 hekim
pnpm dev                                    # web: http://localhost:3000  api: http://localhost:4000/api
```

### PostgreSQL kurulumu (ekipte kullanılan)

- **macOS:** [Postgres.app](https://postgresapp.com) (PostgreSQL 16). Uygulamayı açıp "Initialize" deyin; `createuser`/`createdb`
  komutları için Postgres.app'in `bin` klasörünü PATH'e ekleyin.
- **Windows:** PostgreSQL 16 kurulumu, veri klasörü `C:\pgdata`, Windows servisi `postgresql-dentclub`.
  Servisi başlatmak/durdurmak için: `Start-Service postgresql-dentclub` / `Stop-Service postgresql-dentclub` (yönetici PowerShell).
- Her iki ortamda da `apps/api/.env` içindeki `DATABASE_URL` aynı biçimdedir: `postgresql://dentclub:<şifre>@localhost:5432/dentclub`.
  Şifreler ve giriş bilgileri repoya yazılmaz.
- Yeni bir branch'e geçtikten sonra `pnpm --filter @dentclub/shared build` ve `pnpm --filter @dentclub/api db:migrate` çalıştırın.

## Komutlar

| Komut | Açıklama |
|---|---|
| `pnpm dev` | Tüm uygulamaları geliştirme modunda çalıştırır |
| `pnpm test` | Testler (API testleri ayrı bir test veritabanı ister, aşağıya bakın) |
| `pnpm typecheck` | Tip kontrolü |
| `pnpm build` | Üretim derlemesi |

### Testler

API testleri veritabanına kayıt yazar. Bu yüzden `DATABASE_URL` terminalde verilmemişse ya da veritabanı adı `_test` ile
bitmiyorsa testler çalışmaz; `apps/api/.env` içindeki geliştirme veritabanı kullanılmaz.

```bash
createdb -O dentclub dentclub_test   # bir kez
export DATABASE_URL="postgresql://dentclub:<şifre>@localhost:5432/dentclub_test"
pnpm --filter @dentclub/api db:migrate
pnpm test
```

`export` o terminalde kalır; `pnpm dev` için yeni bir terminal açın.

## API

| Uç nokta | Açıklama |
|---|---|
| `GET /api/health` | Servis ve veritabanı durumu (giriş gerekmez) |
| `POST /api/auth/login` | `{ email, password }` → `{ token, user }` |
| `GET /api/auth/me` | Oturumdaki kullanıcı, rolü ve yetkileri |
