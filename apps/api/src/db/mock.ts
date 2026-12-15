/**
 * Bu haftanın (Pzt–Paz) örnek verisi: hasta, randevu, tedavi planı, ödeme.
 * Ekle: pnpm --filter @dentclub/api db:mock   (önce varsa eski mock'u siler)
 * Sil:  pnpm --filter @dentclub/api db:mock:sil
 * Mock hasta işareti: TC '99900' ile başlar ve not alanı MOCK_NOTE. Silme, bu hastalara bağlı
 * her kaydı (randevu, plan, ödeme, onam, mesaj …) FK zinciriyle bulup siler.
 */
import 'dotenv/config';
import { Pool, type PoolClient } from 'pg';

export const MOCK_NOTE = '[mock] örnek veri';
const TC_PREFIX = '99900';

const FIRST = ['Ayşe', 'Mehmet', 'Zeynep', 'Can', 'Elif', 'Burak', 'Selin', 'Emre', 'Deniz', 'Ece', 'Kerem', 'Melis', 'Ozan', 'Derya', 'Arda', 'İpek', 'Kaan', 'Gizem', 'Tolga', 'Naz', 'Berk', 'Defne', 'Umut', 'Sude'];
const LAST = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Yıldız', 'Aydın', 'Öztürk', 'Arslan', 'Doğan', 'Koç', 'Kurt'];
const SOURCES = ['KAPIDAN', 'TAVSIYE', 'TELEFON', 'WHATSAPP', 'INSTAGRAM', 'WEB'];
const METHODS = ['NAKIT', 'KART', 'KART', 'HAVALE'];

let s = 42;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];

/** Geçerli algoritmalı sahte TC (99900 + 4 hane). */
function fakeTc(i: number): string {
  const d = (TC_PREFIX + String(i).padStart(4, '0')).split('').map(Number);
  const d10 = (((d[0] + d[2] + d[4] + d[6] + d[8]) * 7 - (d[1] + d[3] + d[5] + d[7])) % 10 + 10) % 10;
  const d11 = (d.reduce((a, b) => a + b, 0) + d10) % 10;
  return d.join('') + d10 + d11;
}

/** İstanbul saatine göre bugün (Y, M, D) ve haftanın Pazartesisi. */
function istanbulToday() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [y, m, d] = p.split('-').map(Number);
  const today = new Date(Date.UTC(y, m - 1, d));
  const wd = today.getUTCDay() || 7;
  const monday = new Date(today.getTime() - (wd - 1) * 86400000);
  return { today, monday };
}
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** Gün + İstanbul saati (dakika) → UTC Date. */
const at = (day: Date, min: number) => new Date(day.getTime() + min * 60000 - 3 * 3600000);

async function mockPatientIds(c: PoolClient): Promise<string[]> {
  const r = await c.query(`select id from patients where national_id like $1 or note = $2`, [TC_PREFIX + '%', MOCK_NOTE]);
  return r.rows.map((x) => x.id);
}

const refCache = new Map<string, { child: string; col: string; hasId: boolean }[]>();
async function refsOf(c: PoolClient, table: string) {
  if (!refCache.has(table)) {
    const r = await c.query(
      `select cl.relname child, a.attname col,
              exists(select 1 from information_schema.columns ic where ic.table_name = cl.relname and ic.column_name = 'id') "hasId"
         from pg_constraint k
         join pg_class cl on cl.oid = k.conrelid
         join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1]
        where k.contype = 'f' and k.confrelid = $1::regclass`,
      [table],
    );
    refCache.set(table, r.rows);
  }
  return refCache.get(table)!;
}

/** Satırları, onlara FK ile bağlı tüm alt kayıtlarla birlikte siler. */
async function deleteDeep(c: PoolClient, table: string, ids: string[], seen = new Set<string>()): Promise<void> {
  ids = ids.filter((id) => !seen.has(table + ':' + id));
  if (!ids.length) return;
  ids.forEach((id) => seen.add(table + ':' + id));
  for (const { child, col, hasId } of await refsOf(c, table)) {
    if (hasId) {
      const r = await c.query(`select id from "${child}" where "${col}" = any($1)`, [ids]);
      await deleteDeep(c, child, r.rows.map((x) => x.id), seen);
    } else {
      await c.query(`delete from "${child}" where "${col}" = any($1)`, [ids]);
    }
  }
  await c.query(`delete from "${table}" where id = any($1)`, [ids]);
}

export async function clearMock(c: PoolClient): Promise<number> {
  const ids = await mockPatientIds(c);
  await deleteDeep(c, 'patients', ids);
  return ids.length;
}

export async function addMock(c: PoolClient) {
  const docs = (await c.query(`select id, full_name, role from users where active and role in ('YONETICI','HEKIM','GECE_HEKIMI') order by full_name`)).rows;
  const day = docs.filter((d) => d.role !== 'GECE_HEKIMI');
  const night = docs.find((d) => d.role === 'GECE_HEKIMI');
  if (!day.length) throw new Error('Hekim yok. Önce: SEED_DOCTORS=1 pnpm --filter @dentclub/api db:seed');
  const units = (await c.query(`select id from units order by name`)).rows.map((x) => x.id);
  const procs = (await c.query(`select id, name, default_duration_min dur from procedure_types where active`)).rows;
  const prices = (await c.query(`select id, name, price_kurus, per_tooth from price_items`)).rows;
  const admin = (await c.query(`select id from users where role = 'YONETICI' order by created_at limit 1`)).rows[0]?.id ?? docs[0].id;

  // Hastalar
  const patients: string[] = [];
  for (let i = 0; i < 28; i++) {
    const r = await c.query(
      `insert into patients (first_name, last_name, national_id, birth_date, phone, email, source, note, kvkk_consent_at, marketing_consent)
       values ($1,$2,$3,$4,$5,$6,$7,$8, now(), $9) returning id`,
      [FIRST[i % FIRST.length], pick(LAST), fakeTc(i + 1), `${1960 + Math.floor(rnd() * 45)}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 27)).padStart(2, '0')}`,
        `5559${String(100000 + i).slice(-6)}`, `mock${i + 1}@ornek.local`, pick(SOURCES), MOCK_NOTE, rnd() > 0.5],
    );
    patients.push(r.rows[0].id);
  }

  // Tedavi planları (ilk 14 hasta): 10 onaylı, 4 teklif
  const plans = new Map<string, { id: string; total: number; doctorId: string }>();
  for (let i = 0; i < 14 && prices.length; i++) {
    const pid = patients[i];
    const doctorId = day[i % day.length].id;
    const status = i < 10 ? 'ONAYLANDI' : 'TEKLIF';
    const root = (await c.query(`select gen_random_uuid() id`)).rows[0].id;
    const plan = (await c.query(
      `insert into treatment_plans (root_id, patient_id, doctor_id, title, status, decided_at, decided_by_id, created_by_id)
       values ($1,$2,$3,$4,$5,$6,$7,$7) returning id`,
      [root, pid, doctorId, 'Tedavi planı', status, status === 'ONAYLANDI' ? new Date() : null, doctorId],
    )).rows[0].id;
    const opt = (await c.query(`insert into plan_options (plan_id, label, title) values ($1,'A','Seçenek A') returning id`, [plan])).rows[0].id;
    let total = 0;
    const n = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < n; k++) {
      const p = pick(prices);
      const tooth = p.per_tooth ? pick([11, 14, 16, 21, 26, 36, 37, 46, 47]) : null;
      await c.query(`insert into plan_items (option_id, tooth, price_item_id, name, unit_kurus, sort) values ($1,$2,$3,$4,$5,$6)`, [opt, tooth, p.id, p.name, p.price_kurus, k]);
      total += p.price_kurus;
    }
    await c.query(`update treatment_plans set chosen_option_id = $1 where id = $2`, [status === 'ONAYLANDI' ? opt : null, plan]);
    if (status === 'ONAYLANDI') plans.set(pid, { id: plan, total, doctorId });
  }

  // Randevular: Pzt–Cmt gündüz, her gün gece hekimi
  const { today, monday } = istanbulToday();
  const nowMs = Date.now();
  let appts = 0, pays = 0, pi = 0;
  for (let dIdx = 0; dIdx < 7; dIdx++) {
    const date = new Date(monday.getTime() + dIdx * 86400000);
    const lanes = [
      ...(dIdx < 6 ? day.map((d, k) => ({ doc: d, unit: units[k % units.length], from: 9 * 60, to: 18 * 60 })) : []),
      ...(night ? [{ doc: night, unit: units[units.length - 1], from: 18 * 60, to: 23 * 60 }] : []),
    ];
    for (const lane of lanes) {
      let t = lane.from + (rnd() > 0.5 ? 0 : 30);
      while (t < lane.to - 20) {
        const proc = pick(procs);
        const dur = proc?.dur ?? 30;
        if (t + dur > lane.to) break;
        const start = at(date, t), end = at(date, t + dur);
        const pid = patients[pi++ % patients.length];
        let status: string;
        if (end.getTime() < nowMs) status = rnd() < 0.08 ? 'GELMEDI' : rnd() < 0.06 ? 'IPTAL' : 'TAMAMLANDI';
        else if (start.getTime() <= nowMs) status = 'ODADA';
        else if (start.getTime() - nowMs < 3600000 && ymd(date) === ymd(today)) status = 'GELDI';
        else status = rnd() < 0.6 ? 'ONAYLANDI' : 'PLANLANDI';
        await c.query(
          `insert into appointments (patient_id, doctor_id, unit_id, procedure_type_id, starts_at, ends_at, status, cancel_reason, note, created_by_id)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [pid, lane.doc.id, lane.unit, proc?.id ?? null, start, end, status, status === 'IPTAL' ? 'Hasta iptal etti' : null, MOCK_NOTE, admin],
        );
        appts++;
        const plan = plans.get(pid);
        if (status === 'TAMAMLANDI' && plan && plan.total > 0) {
          const amount = Math.max(50000, Math.round((plan.total * (0.2 + rnd() * 0.3)) / 10000) * 10000);
          const { rows: [pay] } = await c.query(
            `insert into payments (patient_id, plan_id, amount_kurus, method, paid_at, note, created_by_id) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
            [pid, plan.id, amount, pick(METHODS), ymd(date), MOCK_NOTE, admin],
          );
          // DENT-65: ödeme tedaviye dağıtılır (kalanı aşan kısım avanstır).
          await c.query(`insert into payment_allocations (payment_id, plan_id, amount_kurus, created_by_id) values ($1,$2,$3,$4)`, [pay.id, plan.id, Math.min(amount, plan.total), admin]);
          plan.total -= amount;
          pays++;
        }
        t += dur + (rnd() < 0.3 ? 30 : 10);
      }
    }
  }
  return { patients: patients.length, plans: plans.size, appts, pays, week: `${ymd(monday)} – ${ymd(new Date(monday.getTime() + 6 * 86400000))}` };
}

if (typeof require !== 'undefined' && require.main === module) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const remove = process.argv[2] === 'sil';
  (async () => {
    const c = await pool.connect();
    try {
      await c.query('begin');
      const n = await clearMock(c);
      if (remove) console.log(`Mock silindi: ${n} hasta ve bağlı kayıtları.`);
      else {
        const r = await addMock(c);
        console.log(`Mock eklendi (${r.week}): ${r.patients} hasta, ${r.appts} randevu, ${r.plans} onaylı plan, ${r.pays} ödeme.`);
      }
      await c.query('commit');
    } catch (e) {
      await c.query('rollback');
      console.error('Hata, değişiklik geri alındı:', (e as Error).message);
      process.exitCode = 1;
    } finally {
      c.release();
      await pool.end();
    }
  })();
}
