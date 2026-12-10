# Çalışma kuralları

## Her iş bir Jira görevidir

- Jira projesi: **DENT** (enigma-01.atlassian.net). Görevi olmayan iş yapılmaz; gerekirse önce görev açılır.
- Branch adı: `DENT-<no>-<kisa-aciklama>` (ör. `DENT-31-randevu-takvimi`).
- Commit mesajı görev numarasıyla başlar: `DENT-31: Takvim haftalık görünümü`.
- Her görev bir PR ile biter. PR açıklamasında görev numarası, ne değiştiği ve nasıl test edildiği yazılır (şablon otomatik gelir).
- PR, CI yeşil ve en az bir onayla `main`'e birleştirilir. Birleşince Jira görevi "Tamam"a alınır.

## Günlük commit + push

- Her gün iş sonunda yapılan değişiklikler commit edilir ve `detayyazilim/DisPlan` reposuna push edilir (yarım iş de olsa kendi branch'ine).
- Commit mesajı ilgili Jira numarasıyla başlar: `DENT-22: tahsilat ve kasa`.
- `main`'e doğrudan push yok, force push yok; her görev kendi branch'i ve PR'ı ile `main`'e girer.
- `.env`, şifre, anahtar ve hasta görüntüleri (`uploads/`) repoya girmez (`.gitignore`); örnek ayarlar `.env.example`'da tutulur.

## Etiketler

`faz-0`, `faz-1`, `faz-2`, `faz-3`, `pilot` ve modül etiketleri (`m01-randevu` …). Faz planı kapsam dokümanının 6. bölümündedir.

## Kod kuralları

- TypeScript `strict`. Ortak tipler ve rol/yetki matrisi `packages/shared` içinde.
- API'de her uç nokta varsayılan olarak giriş ister. Açık uç noktalar `@Public()` ile, yetki gerektirenler `@RequirePermission(...)` ile işaretlenir.
- Veritabanı değişikliği yalnız migration ile: `src/db/schema.ts` düzenlenir, `pnpm --filter @dentclub/api db:generate --name <aciklama>` çalıştırılır, oluşan SQL commit'lenir.
- Yeni iş kuralı test ile gelir.

## Klinik kuralları (kodda korunmalı)

- Hastaya giden hiçbir mesajda ve onam formunda fiyat yer almaz.
- Anlaşmalı kurumlar ve gece hekimi bilgisi yalnız yetkili rollere görünür.
- Hakediş yalnız hekimlere, seans memnuniyet notu yalnız hekime görünür.
- Hasta kaydına her erişim `access_logs` tablosuna yazılır.
