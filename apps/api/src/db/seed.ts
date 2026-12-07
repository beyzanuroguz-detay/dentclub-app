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

export async function seed(db: NodePgDatabase<typeof schema>): Promise<void> {
  await db
    .insert(schema.units)
    .values(SEED_UNITS.map((name) => ({ name })))
    .onConflictDoNothing();
  await db.insert(schema.procedureTypes).values(SEED_PROCEDURES).onConflictDoNothing();

  // Örnek hekimler, vardiyaları ve örnek fiyat listesi (SEED_DOCTORS=1 ile)
  if (process.env.SEED_DOCTORS === '1') {
    await db.insert(schema.priceItems).values(SEED_PRICES).onConflictDoNothing();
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
