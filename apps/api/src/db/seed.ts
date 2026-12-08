/**
 * Geliştirme verisi: 3 ünit, örnek işlem süreleri, örnek personel.
 * Çalıştırma: pnpm --filter @dentclub/api db:seed
 * SEED_ADMIN_EMAIL ve SEED_ADMIN_PASSWORD verilirse bir yönetici kullanıcı oluşturulur.
 */
import 'dotenv/config';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { hashPassword } from '../auth/password';
import * as schema from './schema';

export const SEED_UNITS = ['Ünit 1', 'Ünit 2', 'Ünit 3'];

// 1.3'te yalnız "ortalama 1 saat" verildi; liste DENT-2'de klinikle netleşecek.
export const SEED_PROCEDURES: { name: string; defaultDurationMin: number }[] = [
  { name: 'Muayene', defaultDurationMin: 20 },
  { name: 'Dolgu', defaultDurationMin: 45 },
  { name: 'Kanal tedavisi', defaultDurationMin: 60 },
  { name: 'Diş taşı temizliği', defaultDurationMin: 30 },
  { name: 'Çekim', defaultDurationMin: 30 },
  { name: 'İmplant', defaultDurationMin: 90 },
  { name: 'İmplant kontrol / dikiş alma', defaultDurationMin: 20 },
  { name: 'Ortodonti kontrol', defaultDurationMin: 20 },
  { name: 'Protez prova', defaultDurationMin: 30 },
  { name: 'Acil', defaultDurationMin: 30 },
];

// ÖRNEK fiyat listesi (kuruş). Gerçek fiyatlar yönetici hekim tarafından Ayarlar > Fiyat listesi'nden girilir.
export const SEED_PRICES: { name: string; category: string; priceKurus: number; perTooth: boolean }[] = [
  { name: 'Muayene', category: 'Genel', priceKurus: 100000, perTooth: false },
  { name: 'Panoramik röntgen', category: 'Genel', priceKurus: 75000, perTooth: false },
  { name: 'Diş taşı temizliği', category: 'Periodontoloji', priceKurus: 200000, perTooth: false },
  { name: 'Kompozit dolgu', category: 'Restoratif', priceKurus: 250000, perTooth: true },
  { name: 'Kanal tedavisi', category: 'Endodonti', priceKurus: 600000, perTooth: true },
  { name: 'Çekim', category: 'Cerrahi', priceKurus: 150000, perTooth: true },
  { name: 'Gömülü diş çekimi', category: 'Cerrahi', priceKurus: 500000, perTooth: true },
  { name: 'İmplant', category: 'İmplant', priceKurus: 2500000, perTooth: true },
  { name: 'Zirkonyum kron', category: 'Protez', priceKurus: 900000, perTooth: true },
  { name: 'Metal destekli porselen kron', category: 'Protez', priceKurus: 550000, perTooth: true },
  { name: 'Şeffaf plak ortodonti', category: 'Ortodonti', priceKurus: 6000000, perTooth: false },
  { name: 'Ofis tipi beyazlatma', category: 'Estetik', priceKurus: 400000, perTooth: false },
];

// ÖRNEK onam şablonları. Klinik, TDB'nin güncel genel onam metnini ve kendi işlem onamlarını Ayarlar > Onam şablonları'ndan girmelidir.
const ORNEK = 'ÖRNEK METİN — kliniğin onaylı metniyle değiştirilmelidir.\n\n';
export const SEED_CONSENTS: { kind: 'GENEL' | 'ISLEM'; title: string; body: string; aftercare: string | null; prices: string[] }[] = [
  { kind: 'GENEL', title: 'Genel bilgilendirme ve onam (TDB)', prices: [], aftercare: null,
    body: ORNEK + 'Muayene, röntgen ve tedavilerim hakkında hekimim tarafından bilgilendirildim. Tedavinin amacı, olası riskleri, alternatifleri ve tedavi yapılmazsa doğabilecek sonuçlar anlatıldı. Sorularım yanıtlandı. Sağlık bilgilerimi eksiksiz ve doğru verdiğimi, değişiklik olursa bildireceğimi beyan ederim. Bu onamı istediğim zaman geri alabileceğimi biliyorum.' },
  { kind: 'ISLEM', title: 'Kanal tedavisi onamı', prices: ['Kanal tedavisi'],
    body: ORNEK + 'Kanal tedavisinin birden fazla seans sürebileceği, tedavi sonrası birkaç gün hassasiyet olabileceği, nadiren tedavinin tekrarlanması ya da dişin çekilmesi gerekebileceği anlatıldı. Kanal tedavisi gören dişin kırılmaya karşı kron ile korunması önerilebilir.',
    aftercare: 'Uyuşukluk geçene kadar yemek yemeyin. Geçici dolgu varsa o taraftan sert gıda çiğnemeyin. Birkaç gün hafif ağrı olabilir; hekiminizin önerdiği ağrı kesiciyi kullanın. Şişlik ya da şiddetli ağrı olursa kliniği arayın.' },
  { kind: 'ISLEM', title: 'Diş çekimi onamı', prices: ['Çekim', 'Gömülü diş çekimi'],
    body: ORNEK + 'Diş çekimi sonrası kanama, şişlik, ağrı, çene açmada kısıtlılık ve nadiren kuru soket, komşu dişlerde hassasiyet ya da geçici uyuşukluk olabileceği anlatıldı. Kan sulandırıcı ilaç kullanımımı hekimime bildirdim.',
    aftercare: 'Tamponu 30 dakika ısırın. İlk 24 saat tükürmeyin, gargara yapmayın, sigara içmeyin, sıcak içecek almayın. Soğuk kompres uygulayın. Kanama durmazsa ya da ateş olursa kliniği arayın.' },
  { kind: 'ISLEM', title: 'İmplant cerrahisi onamı', prices: ['İmplant'],
    body: ORNEK + 'İmplant cerrahisinin aşamaları, iyileşme süresi, kemik yetersizliğinde ek işlem gerekebileceği, implantın kemikle kaynaşmama olasılığı ve sigaranın başarıyı düşürdüğü anlatıldı. Düzenli kontrol ve ağız bakımı gerektiğini biliyorum.',
    aftercare: 'İlk gün soğuk kompres uygulayın, ağzınızı çalkalamayın. Reçete edilen ilaçları düzenli kullanın. Dikiş alımı için kontrol randevunuza gelin. Sigara iyileşmeyi bozar.' },
  { kind: 'ISLEM', title: 'Kron / köprü onamı', prices: ['Zirkonyum kron', 'Metal destekli porselen kron'],
    body: ORNEK + 'Kron/köprü için dişlerin küçültüleceği, geçici kron kullanılacağı, renk ve form uyumunun prova ile belirleneceği, ileride hassasiyet ya da kanal tedavisi gerekebileceği anlatıldı.',
    aftercare: 'Geçici kronla yapışkan ve sert gıdalardan kaçının. Diş ipi kullanırken ipi yandan çekin. Kalıcı kron sonrası ilk günlerde hafif hassasiyet normaldir.' },
];

/** Örnek mesaj şablonları (DENT-12). Klinik kendi metniyle değiştirir. */
export const SEED_MESSAGES: { event: string; channel: 'SMS' | 'WHATSAPP' | 'EPOSTA'; title: string; body: string }[] = [
  { event: 'RANDEVU_ONAY', channel: 'SMS', title: 'Randevu onayı (SMS)', body: 'Sayın {hasta}, {tarih} {saat} tarihli randevunuz oluşturulmuştur. {klinik}' },
  { event: 'RANDEVU_HATIRLATMA', channel: 'SMS', title: 'Randevu hatırlatma (SMS)', body: 'Sayın {hasta}, {tarih} {saat} randevunuzu hatırlatırız. Onaylamak ya da ertelemek için: {link} {klinik}' },
  { event: 'RANDEVU_HATIRLATMA', channel: 'WHATSAPP', title: 'Randevu hatırlatma (WhatsApp)', body: 'Merhaba {hasta}, {tarih} {saat} randevunuzu hatırlatırız. Onaylamak ya da ertelemek için bağlantıya dokunun: {link} {klinik}' },
  { event: 'RANDEVU_DEGISIKLIK', channel: 'SMS', title: 'Randevu değişikliği (SMS)', body: 'Sayın {hasta}, randevunuz {tarih} {saat} olarak değişti. Onaylamak ya da ertelemek için: {link} {klinik}' },
  { event: 'RANDEVU_DEGISIKLIK', channel: 'WHATSAPP', title: 'Randevu değişikliği (WhatsApp)', body: 'Merhaba {hasta}, randevunuz {tarih} {saat} olarak değişti. Onaylamak ya da ertelemek için bağlantıya dokunun: {link} {klinik}' },
  { event: 'TEDAVI_SONRASI', channel: 'WHATSAPP', title: 'Tedavi sonrası bilgilendirme', body: 'Geçmiş olsun {hasta}. İşlem sonrası bilgilendirme notunuzu ekte gönderiyoruz; sorunuz olursa bize yazabilirsiniz. {klinik}' },
  { event: 'KONTROL_HATIRLATMA', channel: 'SMS', title: 'Kontrol zamanı', body: 'Sayın {hasta}, 6 aylık diş kontrolünüzün zamanı geldi. Randevu için bizi arayabilirsiniz. {klinik}' },
  { event: 'YARIM_TEDAVI', channel: 'SMS', title: 'Yarım kalan tedavi', body: 'Sayın {hasta}, tedavinizin devam eden aşamaları için sizi bekliyoruz. Uygun gününüzü bildirmek için bizi arayabilirsiniz. {klinik}' },
  { event: 'UZUN_SURE', channel: 'SMS', title: 'Uzun süredir gelmeyen', body: 'Sayın {hasta}, uzun zamandır görüşemedik. Diş sağlığınız için kontrole bekleriz; randevu için bizi arayabilirsiniz. {klinik}' },
  { event: 'DOGUM_GUNU', channel: 'SMS', title: 'Doğum günü', body: 'Doğum gününüzü kutlarız {hasta}. Size özel küçük bir hediyemiz var; uygun olduğunuzda kliniğimize bekleriz. {klinik}' },
  { event: 'ODEME_HATIRLATMA', channel: 'SMS', title: 'Ödeme hatırlatma (SMS)', body: 'Sayın {hasta}, {tarih} tarihli ödemenizi hatırlatırız. Bilgi için bizi arayabilirsiniz. {klinik}' },
];

export const SEED_RX = [
  { name: 'Çekim sonrası', diagnosis: 'Post op med', items: [
    { name: 'Amoklavin 1 gr tb.', boxes: 1, usage: '2x1', note: null },
    { name: 'Apranax Forte 550 mg tb.', boxes: 1, usage: '2x1', note: 'Tok karnına' },
    { name: 'Klorhex gargara', boxes: 1, usage: '3x1', note: null },
  ] },
  { name: 'Çekim sonrası (penisilin alerjisi)', diagnosis: 'Post op med', items: [
    { name: 'Cleocin 300 mg kaps.', boxes: 1, usage: '3x1', note: null },
    { name: 'Parol 500 mg tb.', boxes: 1, usage: '3x1', note: null },
    { name: 'Klorhex gargara', boxes: 1, usage: '3x1', note: null },
  ] },
  { name: 'Ağrı kesici', diagnosis: 'Pulpitis', items: [{ name: 'Arveles 25 mg tb.', boxes: 1, usage: '2x1', note: 'Tok karnına' }] },
];

export async function seed(db: NodePgDatabase<typeof schema>): Promise<void> {
  await db
    .insert(schema.units)
    .values(SEED_UNITS.map((name) => ({ name })))
    .onConflictDoNothing();
  await db.insert(schema.procedureTypes).values(SEED_PROCEDURES).onConflictDoNothing();
  await db.insert(schema.messageTemplates).values(SEED_MESSAGES).onConflictDoNothing();
  // Reçete şablonları (klinik örneği: çekim sonrası); hekimler Ayarlar > Reçete şablonları'ndan düzenler
  await db.insert(schema.rxTemplates).values(SEED_RX).onConflictDoNothing();

  // Örnek hekimler, vardiyaları ve örnek fiyat listesi (SEED_DOCTORS=1 ile)
  if (process.env.SEED_DOCTORS === '1') {
    // Örnek laboratuvarlar (klinik 3 lab ile çalışır; gerçek adlar Ayarlar > Laboratuvarlar'dan girilir)
    await db.insert(schema.laboratories).values([
      { name: 'Örnek Dental Lab', phone: '2120000001', contact: 'Teknisyen A' },
      { name: 'Örnek Zirkonyum Lab', phone: '2120000002', contact: 'Teknisyen B' },
      { name: 'Örnek Protez Lab', phone: '2120000003', contact: 'Teknisyen C' },
    ]).onConflictDoNothing();

    await db.insert(schema.priceItems).values(SEED_PRICES).onConflictDoNothing();
    const prices = await db.select({ id: schema.priceItems.id, name: schema.priceItems.name }).from(schema.priceItems);
    await db
      .insert(schema.consentTemplates)
      .values(SEED_CONSENTS.map(({ prices: names, ...c }) => ({ ...c, priceItemIds: prices.filter((p) => names.includes(p.name)).map((p) => p.id) })))
      .onConflictDoNothing();
    const pw = await hashPassword(process.env.SEED_DOCTOR_PASSWORD ?? 'degistirin-1234');
    const docs = [
      { fullName: 'Dt. Bersu Leylek', email: 'bersu@dentclub.local', role: 'YONETICI' as const, days: [1, 2, 3, 4, 5, 6], from: '09:00', to: '18:00' },
      { fullName: 'Dt. Nazlı Alpdoğan', email: 'nazli@dentclub.local', role: 'YONETICI' as const, days: [1, 2, 3, 4, 5, 6], from: '09:00', to: '18:00' },
      { fullName: 'Dt. Gece', email: 'gece@dentclub.local', role: 'GECE_HEKIMI' as const, days: [1, 2, 3, 4, 5, 6, 7], from: '18:00', to: '00:00' },
    ];
    for (const d of docs) {
      const [u] = await db
        .insert(schema.users)
        .values({ fullName: d.fullName, email: d.email, passwordHash: pw, role: d.role })
        .onConflictDoNothing()
        .returning();
      if (u) await db.insert(schema.shifts).values(d.days.map((weekday) => ({ userId: u.id, weekday, startsAt: d.from, endsAt: d.to })));
    }
  }

  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (email && password) {
    await db
      .insert(schema.users)
      .values({ fullName: 'Yönetici', email, passwordHash: await hashPassword(password), role: 'YONETICI' })
      .onConflictDoNothing();
  }
}

if (typeof require !== 'undefined' && require.main === module) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  seed(drizzle(pool, { schema }))
    .then(() => console.log('Seed tamam.'))
    .finally(() => pool.end());
}
