/**
 * Testler veritabanına kayıt yazar. Spec dosyaları `.env` dosyasını yüklemeden önce çalışır:
 * DATABASE_URL ortamda verilmemişse ya da veritabanı adı `_test` ile bitmiyorsa hiçbir test başlamaz.
 */
const url = process.env.DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('Testler yalnız adı _test ile biten veritabanında çalışır. DATABASE_URL değişkenini ortamda verin (bkz. README, "Testler").');
}
