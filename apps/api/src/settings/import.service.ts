import { Inject, Injectable } from '@nestjs/common';
import {
  IMPORT_FIELDS, IMPORT_KINDS, isDoctorRole, isValidTc, isValidTooth, parseTime, parseTlToKurus, parseTrDate,
  type ImportKind, type ImportResult,
} from '@dentclub/shared';
import { INACTIVE_STATUSES } from '@dentclub/shared';
import { and, asc, eq, gt, lt, notInArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { CLINIC_OFFSET, toClinicLocal } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { appointments, openingBalances, patients, planItems, planOptions, priceItems, treatmentPlans, users } from '../db/schema';

export const MAX_IMPORT_ROWS = 5000;
export const importSchema = z.object({
  dryRun: z.boolean().default(true),
  /** İstemci başlıkları alan anahtarlarına eşler; satır no dosyadaki satırdır. */
  rows: z
    .array(z.object({ row: z.number().int().min(1), values: z.record(z.string(), z.string().max(2000)) }))
    .min(1, 'Aktarılacak satır yok')
    .max(MAX_IMPORT_ROWS, `Bir seferde en fazla ${MAX_IMPORT_ROWS} satır aktarılabilir`),
});
export type ImportParsed = z.infer<typeof importSchema>;
type Row = ImportParsed['rows'][number];
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

class DryRun extends Error {}

const lower = (s: string) => s.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();
const normPhone = (v: string) => v.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '');
const normName = (v: string) => lower(v.replace(/^dt\.?\s*/i, ''));

/** Kimlik sütunlarından hasta bulur: TC → telefon (+ ad soyad, birden çok eşleşmede). */
class PatientIndex {
  private byTc = new Map<string, string>();
  private byPhone = new Map<string, { id: string; name: string }[]>();
  constructor(rows: { id: string; nationalId: string | null; phone: string; firstName: string; lastName: string }[]) {
    for (const p of rows) this.add(p);
  }
  add(p: { id: string; nationalId: string | null; phone: string; firstName: string; lastName: string }) {
    if (p.nationalId) this.byTc.set(p.nationalId, p.id);
    const list = this.byPhone.get(p.phone) ?? [];
    list.push({ id: p.id, name: lower(`${p.firstName} ${p.lastName}`) });
    this.byPhone.set(p.phone, list);
  }
  hasTc(tc: string) {
    return this.byTc.has(tc);
  }
  samePerson(phone: string, name: string) {
    return (this.byPhone.get(phone) ?? []).some((p) => p.name === lower(name));
  }
  find(v: Record<string, string>): string | string[] {
    const tc = v.tc?.trim();
    if (tc) return this.byTc.get(tc) ?? [`TC ${tc} ile hasta bulunamadı`];
    const phone = normPhone(v.telefon ?? '');
    if (!phone) return ['Hasta için TC ya da telefon gerekli'];
    const list = this.byPhone.get(phone) ?? [];
    if (!list.length) return [`${phone} telefonlu hasta bulunamadı`];
    if (list.length === 1) return list[0].id;
    const name = v.adSoyad ? lower(v.adSoyad) : '';
    const hit = list.filter((p) => p.name === name);
    return hit.length === 1 ? hit[0].id : ['Bu telefonla birden çok hasta var; ad soyad sütununu ekleyin'];
  }
}

/**
 * Ayarlar > Veri aktarımı (X-06): Excel/Word'den hasta, randevu, plan, açılış bakiyesi.
 * Hatalı satırlar atlanır ve raporlanır; dryRun ile hiçbir şey yazılmadan kontrol edilir.
 * Tüm aktarım tek işlemdir (yarıda kalırsa hiçbir satır yazılmaz).
 */
@Injectable()
export class ImportService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly log: AccessLogService,
  ) {}

  async run(kind: ImportKind, input: ImportParsed, actor: AuthUser): Promise<ImportResult> {
    const result: ImportResult = { kind, dryRun: input.dryRun, total: input.rows.length, created: 0, skipped: 0, errors: [], conflicts: [] };
    const required = IMPORT_FIELDS[kind].filter((f) => f.required);
    try {
      await this.db.transaction(async (tx) => {
        const ctx = await this.context(tx);
        const err = (row: number, message: string) => result.errors.push({ row, message });
        const valid: Row[] = [];
        for (const r of input.rows) {
          const v = r.values;
          if (kind === 'HASTA' && !v.ad && !v.soyad && v.adSoyad) {
            const parts = v.adSoyad.trim().split(/\s+/);
            v.soyad = parts.length > 1 ? parts.pop()! : '';
            v.ad = parts.join(' ');
          }
          const missing = required.filter((f) => !v[f.key]?.trim());
          if (missing.length) err(r.row, `Eksik: ${missing.map((f) => f.label).join(', ')}`);
          else valid.push(r);
        }
        const handler = { HASTA: this.patients, RANDEVU: this.appointments, PLAN: this.plans, BAKIYE: this.balances }[kind];
        await handler.call(this, tx, valid, ctx, actor, result, err);
        result.errors.sort((a, b) => a.row - b.row);
        result.conflicts.sort((a, b) => a.row - b.row);
        if (input.dryRun) throw new DryRun();
      });
    } catch (e) {
      if (!(e instanceof DryRun)) throw e;
    }
    if (!input.dryRun) {
      await this.log.log({ userId: actor.id, action: 'aktarim:calistir', detail: `${IMPORT_KINDS[kind]}: ${result.created} eklendi, ${result.skipped} atlandı, ${result.errors.length} hatalı${result.conflicts.length ? `, ${result.conflicts.length} çakışan` : ''}` });
    }
    return result;
  }

  private async context(tx: Tx) {
    const [pts, docs, prices] = await Promise.all([
      tx.select({ id: patients.id, nationalId: patients.nationalId, phone: patients.phone, firstName: patients.firstName, lastName: patients.lastName }).from(patients),
      tx.select({ id: users.id, fullName: users.fullName, email: users.email, role: users.role }).from(users),
      tx.select({ id: priceItems.id, name: priceItems.name }).from(priceItems),
    ]);
    const doctors = docs.filter((d) => isDoctorRole(d.role));
    return {
      idx: new PatientIndex(pts),
      doctor(v: string): string | null {
        const n = normName(v);
        const hit = doctors.filter((d) => d.email === n || normName(d.fullName) === n || normName(d.fullName).split(' ').includes(n));
        return hit.length === 1 ? hit[0].id : null;
      },
      price: new Map(prices.map((p) => [lower(p.name), p.id])),
    };
  }

  private async patients(tx: Tx, rows: Row[], ctx: Awaited<ReturnType<ImportService['context']>>, actor: AuthUser, res: ImportResult, err: (r: number, m: string) => void) {
    for (const { row, values: v } of rows) {
      const phone = normPhone(v.telefon);
      const tc = v.tc?.replace(/\D/g, '') || null;
      const birth = v.dogumTarihi ? parseTrDate(v.dogumTarihi) : null;
      const email = v.eposta?.trim() || null;
      if (phone.length !== 10) { err(row, 'Telefon 10 haneli olmalı'); continue; }
      if (tc && !isValidTc(tc)) { err(row, 'TC kimlik no geçersiz'); continue; }
      if (v.dogumTarihi && !birth) { err(row, 'Doğum tarihi okunamadı (GG.AA.YYYY)'); continue; }
      if (email && !z.email().safeParse(email).success) { err(row, 'E-posta geçersiz'); continue; }
      const firstName = v.ad.trim();
      const lastName = v.soyad.trim();
      if ((tc && ctx.idx.hasTc(tc)) || ctx.idx.samePerson(phone, `${firstName} ${lastName}`)) { res.skipped++; continue; }
      const notes = [v.not?.trim(), tc ? null : 'TC eksik (aktarım)'].filter(Boolean).join(' · ');
      const [p] = await tx
        .insert(patients)
        .values({ firstName, lastName, phone, nationalId: tc, birthDate: birth, email, address: v.adres?.trim() || null, note: notes || null, source: 'DIGER' })
        .returning({ id: patients.id, nationalId: patients.nationalId, phone: patients.phone, firstName: patients.firstName, lastName: patients.lastName });
      ctx.idx.add(p);
      res.created++;
    }
  }

  private async appointments(tx: Tx, rows: Row[], ctx: Awaited<ReturnType<ImportService['context']>>, actor: AuthUser, res: ImportResult, err: (r: number, m: string) => void) {
    const now = Date.now();
    /** Bu aktarımda eklenen randevu → dosyadaki satırı. */
    const fromFile = new Map<string, number>();
    for (const { row, values: v } of rows) {
      const pid = ctx.idx.find(v);
      if (typeof pid !== 'string') { err(row, pid[0]); continue; }
      const doctorId = ctx.doctor(v.hekim);
      if (!doctorId) { err(row, `Hekim bulunamadı: ${v.hekim}`); continue; }
      const date = parseTrDate(v.tarih);
      const time = parseTime(v.saat);
      if (!date || !time) { err(row, 'Tarih/saat okunamadı (GG.AA.YYYY, SS:DD)'); continue; }
      const dur = v.sure ? Number(v.sure) : 30;
      if (!Number.isInteger(dur) || dur < 5 || dur > 480) { err(row, 'Süre 5–480 dakika olmalı'); continue; }
      const startsAt = new Date(`${date}T${time}:00${CLINIC_OFFSET}`);
      const endsAt = new Date(startsAt.getTime() + dur * 60_000);
      const clashes = await tx
        .select({ id: appointments.id, startsAt: appointments.startsAt, firstName: patients.firstName, lastName: patients.lastName })
        .from(appointments).innerJoin(patients, eq(patients.id, appointments.patientId))
        .where(and(eq(appointments.doctorId, doctorId), notInArray(appointments.status, [...INACTIVE_STATUSES]), lt(appointments.startsAt, endsAt), gt(appointments.endsAt, startsAt)))
        .orderBy(asc(appointments.startsAt));
      const [added] = await tx.insert(appointments).values({
        patientId: pid, doctorId, startsAt, endsAt,
        status: startsAt.getTime() < now ? 'TAMAMLANDI' : 'PLANLANDI', note: v.not?.trim() || null, createdById: actor.id,
      }).returning({ id: appointments.id });
      fromFile.set(added.id, row);
      if (clashes.length) {
        const others = clashes.map((c) => {
          const other = fromFile.get(c.id);
          return other ? `dosyadaki satır ${other}` : `kayıtlı randevu (${c.firstName} ${c.lastName}, ${toClinicLocal(c.startsAt).time.slice(0, 5)})`;
        });
        res.conflicts.push({ row, message: `${v.hekim.trim()}, ${v.tarih.trim()} ${time}: ${others.join(', ')} ile çakışıyor` });
      }
      res.created++;
    }
  }

  private async plans(tx: Tx, rows: Row[], ctx: Awaited<ReturnType<ImportService['context']>>, actor: AuthUser, res: ImportResult, err: (r: number, m: string) => void) {
    type Item = { tooth: number | null; name: string; unitKurus: number; qty: number; priceItemId: string | null };
    const groups = new Map<string, { patientId: string; doctorId: string; title: string; approved: boolean; items: Item[] }>();
    for (const { row, values: v } of rows) {
      const pid = ctx.idx.find(v);
      if (typeof pid !== 'string') { err(row, pid[0]); continue; }
      const doctorId = ctx.doctor(v.hekim);
      if (!doctorId) { err(row, `Hekim bulunamadı: ${v.hekim}`); continue; }
      const unit = parseTlToKurus(v.tutar);
      if (unit === null || unit < 0) { err(row, 'Tutar okunamadı'); continue; }
      const tooth = v.dis?.trim() ? Number(v.dis) : null;
      if (tooth !== null && !isValidTooth(tooth)) { err(row, `Diş no geçersiz: ${v.dis}`); continue; }
      const qty = v.adet?.trim() ? Number(v.adet) : 1;
      if (!Number.isInteger(qty) || qty < 1 || qty > 99) { err(row, 'Adet 1–99 olmalı'); continue; }
      const title = v.baslik?.trim() || 'Aktarılan plan';
      const key = `${pid}|${doctorId}|${lower(title)}`;
      const g = groups.get(key) ?? { patientId: pid, doctorId, title, approved: false, items: [] };
      if (/onay/i.test(v.durum ?? '')) g.approved = true;
      g.items.push({ tooth, name: v.kalem.trim(), unitKurus: unit, qty, priceItemId: ctx.price.get(lower(v.kalem)) ?? null });
      groups.set(key, g);
    }
    for (const g of groups.values()) {
      const id = randomUUID();
      const now = new Date();
      await tx.insert(treatmentPlans).values({
        id, rootId: id, patientId: g.patientId, doctorId: g.doctorId, title: g.title, status: g.approved ? 'ONAYLANDI' : 'TEKLIF', createdById: actor.id,
        ...(g.approved ? { decidedAt: now, decidedById: actor.id } : {}),
      });
      const [opt] = await tx.insert(planOptions).values({ planId: id, label: 'A', title: g.title }).returning({ id: planOptions.id });
      await tx.insert(planItems).values(g.items.map((it, i) => ({ ...it, optionId: opt.id, sort: i, note: 'Aktarım' })));
      if (g.approved) await tx.update(treatmentPlans).set({ chosenOptionId: opt.id }).where(eq(treatmentPlans.id, id));
      res.created += g.items.length;
    }
  }

  private async balances(tx: Tx, rows: Row[], ctx: Awaited<ReturnType<ImportService['context']>>, actor: AuthUser, res: ImportResult, err: (r: number, m: string) => void) {
    for (const { row, values: v } of rows) {
      const pid = ctx.idx.find(v);
      if (typeof pid !== 'string') { err(row, pid[0]); continue; }
      const amount = parseTlToKurus(v.tutar);
      if (amount === null) { err(row, 'Bakiye okunamadı'); continue; }
      if (amount === 0) { res.skipped++; continue; }
      await tx.insert(openingBalances).values({ patientId: pid, amountKurus: amount, note: v.not?.trim() || null, createdById: actor.id });
      res.created++;
    }
  }
}
