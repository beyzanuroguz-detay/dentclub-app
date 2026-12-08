import { ConflictException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  adIssues, APPOINTMENT_MESSAGE_KINDS, isBirthday, MARKETING_EVENTS, namesDoctor, NO_DOCTOR_IN_MESSAGE, RESCHEDULE_DELAY_MIN, RESCHEDULE_TEMPLATE, RECALL_KINDS, RECALL_RULES, renderMessage, visitBucket,
  type AppointmentStatus, type ChannelSettings, type MessageEvent, type OutboundKind, type OutboundMessageView, type OutboundStatus,
  type PublicReminderView, type RecallCandidate, type RecallKind, type RecallOverview, type RecallSendResult, type ReminderReply, type UpcomingReminder,
} from '@dentclub/shared';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, inArray, lte, sql, type SQL } from 'drizzle-orm';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { clinicToday, toClinicLocal } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { appointments, messageTemplates, outboundMessages, patients, users } from '../db/schema';
import { NotificationsService } from '../mobile/notifications.service';
import { MessagesService } from '../settings/messages.service';
import { MessageSender } from './message-sender';

interface Target { id: string; firstName: string; lastName: string; phone: string; marketingConsent: boolean }
interface Ctx { appointmentId?: string; token?: string; slotAt?: Date; vars?: Record<string, string>; actorId?: string | null; settings: ChannelSettings; record?: boolean }
interface PatientRow { id: string; first_name: string; last_name: string; phone: string; iys: boolean; birth_date: string | null; last_visit: string | null; has_future: boolean; open_items: number; open_plan: string | null; plan_since: string | null }

const OPEN = ['PLANLANDI', 'ONAYLANDI'] as const;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const trDate = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/** Tedavi sonu, kontrol ve hatırlatmalar (T-01…T-04). */
@Injectable()
export class RecallService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Hatırlatma');
  private timer: NodeJS.Timeout | null = null;
  private pendingTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly messages: MessagesService,
    private readonly sender: MessageSender,
    private readonly notifications: NotificationsService,
    private readonly accessLog: AccessLogService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST) return;
    const run = async () => {
      try {
        await this.runReminders();
        await this.runDaily();
      } catch (e) {
        this.logger.warn(`Hatırlatma işi: ${(e as Error).message}`);
      }
    };
    setTimeout(run, 15_000);
    this.timer = setInterval(run, 15 * 60 * 1000);
    this.pendingTimer = setInterval(() => {
      this.sendPendingChanges().catch((e) => this.logger.warn(`Değişiklik mesajı: ${(e as Error).message}`));
    }, 60 * 1000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.pendingTimer) clearInterval(this.pendingTimer);
  }

  // ── T-01…T-03 ──
  async overview(): Promise<RecallOverview> {
    const settings = await this.messages.channels();
    const lists = await this.candidates();
    const until = new Date(Date.now() + (Math.max(settings.reminderHours, 24) + 24) * 3_600_000);
    const appts = await this.db
      .select({ id: appointments.id, startsAt: appointments.startsAt, status: appointments.status, pid: patients.id, f: patients.firstName, l: patients.lastName, doctor: users.fullName })
      .from(appointments).innerJoin(patients, eq(patients.id, appointments.patientId)).innerJoin(users, eq(users.id, appointments.doctorId))
      .where(and(sql`${appointments.startsAt} > now()`, sql`${appointments.startsAt} <= ${until}`, inArray(appointments.status, ['PLANLANDI', 'ONAYLANDI', 'IPTAL'])))
      .orderBy(appointments.startsAt);
    const msgs = appts.length
      ? await this.db.select().from(outboundMessages).where(and(inArray(outboundMessages.appointmentId, appts.map((a) => a.id)), inArray(outboundMessages.kind, APPOINTMENT_MESSAGE_KINDS))).orderBy(desc(outboundMessages.createdAt))
      : [];
    const upcoming: UpcomingReminder[] = appts
      .map((a) => {
        const m = msgs.find((x) => x.appointmentId === a.id && x.slotAt?.getTime() === a.startsAt.getTime());
        return {
          appointmentId: a.id, patient: { id: a.pid, name: `${a.f} ${a.l}` }, doctor: a.doctor, startsAt: a.startsAt.toISOString(), status: a.status as AppointmentStatus,
          sentAt: m?.createdAt.toISOString() ?? null, messageStatus: (m?.status as OutboundStatus) ?? null, reply: (m?.reply as ReminderReply) ?? null, token: m?.status === 'GONDERILDI' ? m.token : null,
        };
      })
      .filter((a) => a.status !== 'IPTAL' || a.reply === 'ERTELE');
    return { upcoming, lists, log: await this.log() };
  }

  /** T-02 listeleri. Gelecek randevusu olan hasta kontrol/yarım/uzun süre listelerine girmez. */
  async candidates(today = clinicToday()): Promise<Record<RecallKind, RecallCandidate[]>> {
    const rows = await this.patientRows();
    const sent = await this.lastSent();
    const lists = Object.fromEntries(Object.keys(RECALL_KINDS).map((k) => [k, []])) as unknown as Record<RecallKind, RecallCandidate[]>;
    const yarimLimit = addDays(today, -RECALL_RULES.yarimGun);
    for (const r of rows) {
      const c = (kind: RecallKind, detail: string | null): RecallCandidate => ({
        patient: { id: r.id, name: `${r.first_name} ${r.last_name}`, phone: r.phone }, kind, lastVisit: r.last_visit, detail, iys: r.iys, lastSentAt: sent.get(`${r.id}:${kind}`) ?? null,
      });
      if (isBirthday(r.birth_date, today)) lists.DOGUM_GUNU.push(c('DOGUM_GUNU', null));
      if (r.has_future) continue;
      if (r.open_items > 0) {
        const since = r.last_visit ?? r.plan_since;
        if (since && since <= yarimLimit) lists.YARIM_TEDAVI.push(c('YARIM_TEDAVI', `${r.open_items} kalem yapılmadı · ${r.open_plan}`));
        continue;
      }
      const b = visitBucket(r.last_visit, today);
      if (b) lists[b].push(c(b, null));
    }
    for (const l of Object.values(lists)) l.sort((a, b) => (a.lastVisit ?? '').localeCompare(b.lastVisit ?? '') || a.patient.name.localeCompare(b.patient.name, 'tr'));
    return lists;
  }

  /** Listeden seçilen hastalara gönderim (asistan/hekim). */
  async send(kind: RecallKind, patientIds: string[], actor: AuthUser, today = clinicToday()): Promise<RecallSendResult> {
    const settings = await this.messages.channels();
    const lists = await this.candidates(today);
    const allowed = new Map(lists[kind].map((c) => [c.patient.id, c]));
    const targets = await this.db.select().from(patients).where(inArray(patients.id, patientIds));
    const result: RecallSendResult = { sent: 0, skipped: [] };
    for (const p of targets) {
      const name = `${p.firstName} ${p.lastName}`;
      const cand = allowed.get(p.id);
      const reason = !cand ? 'Listede değil' : this.recentReason(kind, cand.lastSentAt, today);
      if (reason) { result.skipped.push({ name, reason }); continue; }
      const r = await this.dispatch(p, kind, { settings, actorId: actor.id });
      if (r.status === 'GONDERILDI') result.sent++;
      else result.skipped.push({ name, reason: r.reason ?? 'Gönderilemedi' });
    }
    await this.accessLog.log({ userId: actor.id, action: 'mesaj:gonder', detail: `${RECALL_KINDS[kind]} · ${result.sent}/${patientIds.length}` });
    return result;
  }

  // ── otomatik işler ──
  /** Randevudan reminderHours (varsayılan 24) saat önce, onay/erteleme bağlantısıyla. Her randevuya bir kez. */
  async runReminders(now = new Date()): Promise<number> {
    const settings = await this.messages.channels();
    const until = new Date(now.getTime() + settings.reminderHours * 3_600_000);
    const due = await this.db
      .select({ a: appointments, p: patients })
      .from(appointments).innerJoin(patients, eq(patients.id, appointments.patientId))
      .where(and(
        sql`${appointments.startsAt} > ${now}`, sql`${appointments.startsAt} <= ${until}`, inArray(appointments.status, [...OPEN]),
        // Yalnız bu saat için gitmiş mesaj sayılır. Bekleyen değişiklik mesajı varken hatırlatma atılmaz;
        // değişiklik mesajı hatırlatma penceresinde gittiyse hatırlatmanın yerini tutar.
        sql`not exists (select 1 from ${outboundMessages} o where o.appointment_id = ${appointments.id} and (
          (o.kind = 'RANDEVU_HATIRLATMA' and o.slot_at = ${appointments.startsAt})
          or (o.kind = 'RANDEVU_DEGISIKLIK' and o.status = 'BEKLIYOR')
          or (o.kind = 'RANDEVU_DEGISIKLIK' and o.status = 'GONDERILDI' and o.slot_at = ${appointments.startsAt}
              and o.created_at >= ${appointments.startsAt} - make_interval(hours => ${settings.reminderHours}::int))))`,
      ));
    for (const { a, p } of due) await this.sendAppointmentMessage('RANDEVU_HATIRLATMA', a, p, settings);
    return due.length;
  }

  /**
   * Gün ya da saat değişti (taşımayla aynı işlemde çağrılır). Randevunun yeni durumunu döner.
   * Hastaya daha önce mesaj gittiyse yeni saat {@link RESCHEDULE_DELAY_MIN} dakika sonra bildirilmek üzere sıraya alınır;
   * hastanın bildiği saate geri dönüldüyse hiçbir şey gönderilmez ve verdiği onay geri gelir.
   */
  async rescheduled(tx: Tx, a: { id: string; patientId: string; startsAt: Date }, actorId: string, now = new Date()): Promise<'PLANLANDI' | 'ONAYLANDI'> {
    await tx.delete(outboundMessages).where(and(eq(outboundMessages.appointmentId, a.id), eq(outboundMessages.status, 'BEKLIYOR')));
    const known = await this.announced(tx, a.id);
    if (!known) return 'PLANLANDI';
    if (known.slotAt?.getTime() === a.startsAt.getTime()) return known.reply === 'ONAY' ? 'ONAYLANDI' : 'PLANLANDI';
    await tx.insert(outboundMessages).values({
      patientId: a.patientId, appointmentId: a.id, kind: 'RANDEVU_DEGISIKLIK', status: 'BEKLIYOR', slotAt: a.startsAt,
      sendAfter: new Date(now.getTime() + RESCHEDULE_DELAY_MIN * 60_000), createdById: actorId,
    });
    return 'PLANLANDI';
  }

  /** Bekleme süresi dolan saat değişikliği mesajları. */
  async sendPendingChanges(now = new Date()): Promise<number> {
    const due = await this.db.select({ id: outboundMessages.id }).from(outboundMessages)
      .where(and(eq(outboundMessages.status, 'BEKLIYOR'), lte(outboundMessages.sendAfter, now)));
    let sent = 0;
    for (const { id } of due) {
      // Önce sıradan alınır: bu arada yeniden taşınan ya da başka sunucunun aldığı mesaj gitmez.
      const [queued] = await this.db.delete(outboundMessages).where(and(eq(outboundMessages.id, id), eq(outboundMessages.status, 'BEKLIYOR'))).returning();
      if (!queued?.appointmentId) continue;
      const [row] = await this.db
        .select({ a: appointments, p: patients })
        .from(appointments).innerJoin(patients, eq(patients.id, appointments.patientId))
        .where(eq(appointments.id, queued.appointmentId));
      if (!row || row.a.startsAt <= now || !(OPEN as readonly string[]).includes(row.a.status)) continue;
      if ((await this.announced(this.db, row.a.id))?.slotAt?.getTime() === row.a.startsAt.getTime()) continue;
      await this.sendAppointmentMessage('RANDEVU_DEGISIKLIK', row.a, row.p, await this.messages.channels(), queued.createdById);
      sent++;
    }
    return sent;
  }

  /** Hastaya en son ulaşan randevu mesajı: bildiği saat ve yanıtı. */
  private async announced(db: Database | Tx, appointmentId: string) {
    const [m] = await db.select({ slotAt: outboundMessages.slotAt, reply: outboundMessages.reply }).from(outboundMessages)
      .where(and(eq(outboundMessages.appointmentId, appointmentId), eq(outboundMessages.status, 'GONDERILDI'), inArray(outboundMessages.kind, APPOINTMENT_MESSAGE_KINDS)))
      .orderBy(desc(outboundMessages.createdAt)).limit(1);
    return m ?? null;
  }

  private async sendAppointmentMessage(kind: OutboundKind, a: { id: string; startsAt: Date }, p: Target, settings: ChannelSettings, actorId?: string | null) {
    const base = (process.env.PUBLIC_URL || process.env.WEB_ORIGIN || 'http://localhost:3000').replace(/\/$/, '');
    const token = randomBytes(18).toString('base64url');
    const local = toClinicLocal(a.startsAt);
    await this.dispatch(p, kind, {
      settings, appointmentId: a.id, token, slotAt: a.startsAt, record: true, actorId,
      vars: { tarih: trDate(local.date), saat: local.time.slice(0, 5), link: `${base}/#r/${token}` },
    });
  }

  /** Doğum günü (yılda bir) ve 6 aylık kontrol (son gelişten sonra bir kez): yalnız İYS izni olan hastaya, saat 10'dan sonra. */
  async runDaily(now = new Date()): Promise<{ birthday: number; kontrol: number }> {
    const local = toClinicLocal(now);
    if (Number(local.time.slice(0, 2)) < RECALL_RULES.gonderimSaati) return { birthday: 0, kontrol: 0 };
    const today = local.date;
    const settings = await this.messages.channels();
    const lists = await this.candidates(today);
    const ids = [...lists.DOGUM_GUNU, ...lists.KONTROL_HATIRLATMA].filter((c) => c.iys).map((c) => c.patient.id);
    const rows = ids.length ? await this.db.select().from(patients).where(inArray(patients.id, ids)) : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    let birthday = 0, kontrol = 0;
    for (const c of lists.DOGUM_GUNU.filter((x) => x.iys && !(x.lastSentAt && x.lastSentAt.slice(0, 4) === today.slice(0, 4)))) {
      if ((await this.dispatch(byId.get(c.patient.id)!, 'DOGUM_GUNU', { settings })).status === 'GONDERILDI') birthday++;
    }
    for (const c of lists.KONTROL_HATIRLATMA.filter((x) => x.iys && !(x.lastSentAt && x.lastVisit && x.lastSentAt.slice(0, 10) > x.lastVisit))) {
      if ((await this.dispatch(byId.get(c.patient.id)!, 'KONTROL_HATIRLATMA', { settings })).status === 'GONDERILDI') kontrol++;
    }
    return { birthday, kontrol };
  }

  // ── T-04 hastanın bağlantısı (oturumsuz) ──
  async publicView(token: string): Promise<PublicReminderView> {
    const r = await this.byToken(token);
    const settings = await this.messages.channels();
    return {
      firstName: r.firstName, startsAt: r.startsAt.toISOString(), clinicName: settings.clinicName,
      reply: (r.reply as ReminderReply) ?? null, closed: !r.reply && (r.startsAt <= new Date() || !(OPEN as readonly string[]).includes(r.status)),
    };
  }

  async answer(token: string, reply: ReminderReply): Promise<PublicReminderView> {
    const r = await this.byToken(token);
    if (r.reply === reply) return this.publicView(token);
    if (r.reply || r.startsAt <= new Date() || !(OPEN as readonly string[]).includes(r.status)) throw new ConflictException('Bu bağlantı artık kullanılamaz. Lütfen kliniği arayın.');
    await this.db.transaction(async (tx) => {
      await tx.update(outboundMessages).set({ reply, repliedAt: new Date() }).where(eq(outboundMessages.id, r.id));
      const done = await tx.update(appointments)
        .set(reply === 'ONAY' ? { status: 'ONAYLANDI', updatedAt: new Date() } : { status: 'IPTAL', cancelReason: 'Hasta ertelemek istedi (hatırlatma bağlantısı)', updatedAt: new Date() })
        // Yanıt sırasında randevu taşındıysa bağlantı artık geçersizdir.
        .where(and(eq(appointments.id, r.appointmentId!), eq(appointments.startsAt, r.startsAt)))
        .returning({ id: appointments.id });
      if (!done.length) throw new ConflictException('Bu bağlantı artık kullanılamaz. Lütfen kliniği arayın.');
    });
    if (reply === 'ERTELE') {
      const assistants = (await this.db.select({ id: users.id }).from(users).where(and(eq(users.role, 'ASISTAN'), eq(users.active, true)))).map((u) => u.id);
      const local = toClinicLocal(r.startsAt);
      for (const u of new Set([r.doctorId, ...assistants])) {
        await this.notifications.notify(u, { kind: 'RANDEVU_ERTELEME', title: 'Hasta ertelemek istiyor', body: `${r.firstName} ${r.lastName} · ${trDate(local.date)} ${local.time.slice(0, 5)} randevusu boşaldı; yeni gün için arayın.`, link: `hastalar/${r.patientId}` });
      }
    }
    return this.publicView(token);
  }

  // ── yardımcılar ──
  /** Tek mesaj: İYS → kanal/şablon → reklam kuralı → gönderim → kayıt. */
  private async dispatch(p: Target, kind: OutboundKind, ctx: Ctx): Promise<{ status: OutboundStatus; reason?: string }> {
    let status: OutboundStatus = 'ATLANDI';
    let reason: string | undefined;
    let channel: 'SMS' | 'WHATSAPP' | null = null;
    let body: string | null = null;
    if (MARKETING_EVENTS.includes(kind as MessageEvent) && !p.marketingConsent) reason = 'Ticari ileti izni (İYS) yok';
    else {
      const all = await this.db.select().from(messageTemplates).where(eq(messageTemplates.event, kind));
      // Değişiklik bildirimi, şablon eklenmemiş kurulumda da gitsin; pasif şablon ise gönderimi kapatır.
      const tpls = !all.length && kind === 'RANDEVU_DEGISIKLIK'
        ? (['WHATSAPP', 'SMS'] as const).map((channel) => ({ channel, body: RESCHEDULE_TEMPLATE }))
        : all.filter((t) => t.active);
      const tpl = (ctx.settings.whatsapp.enabled && tpls.find((t) => t.channel === 'WHATSAPP')) || (ctx.settings.sms.enabled && tpls.find((t) => t.channel === 'SMS')) || null;
      if (!tpl) reason = 'Etkin kanal ya da şablon yok';
      else {
        channel = tpl.channel as 'SMS' | 'WHATSAPP';
        body = renderMessage(tpl.body, { hasta: `${p.firstName} ${p.lastName}`, klinik: ctx.settings.clinicName, ...ctx.vars });
        const ad = adIssues(body);
        if (ad.length) reason = `Şablon reklam kuralına aykırı: ${ad[0]}`;
        else if (namesDoctor(tpl.body, await this.messages.doctorNames())) reason = NO_DOCTOR_IN_MESSAGE;
        else {
          try {
            await this.sender.send(channel, p.phone, body, ctx.settings);
            status = 'GONDERILDI';
          } catch (e) {
            status = 'HATA';
            reason = (e as Error).message;
          }
        }
      }
    }
    if (status !== 'ATLANDI' || ctx.record) {
      await this.db.insert(outboundMessages).values({
        patientId: p.id, appointmentId: ctx.appointmentId ?? null, kind, channel, body, status, error: reason ?? null, token: ctx.token ?? null, slotAt: ctx.slotAt ?? null, createdById: ctx.actorId ?? null,
      });
    }
    return { status, reason };
  }

  private recentReason(kind: RecallKind, lastSentAt: string | null, today: string): string | null {
    if (!lastSentAt) return null;
    if (kind === 'DOGUM_GUNU') return lastSentAt.slice(0, 4) === today.slice(0, 4) ? 'Bu yıl gönderildi' : null;
    return lastSentAt.slice(0, 10) > addDays(today, -RECALL_RULES.tekrarGun) ? `Son ${RECALL_RULES.tekrarGun} günde gönderildi` : null;
  }

  private async byToken(token: string) {
    const [r] = await this.db
      .select({ id: outboundMessages.id, reply: outboundMessages.reply, appointmentId: outboundMessages.appointmentId, startsAt: appointments.startsAt, status: appointments.status, doctorId: appointments.doctorId, patientId: patients.id, firstName: patients.firstName, lastName: patients.lastName })
      .from(outboundMessages)
      .innerJoin(appointments, eq(appointments.id, outboundMessages.appointmentId))
      .innerJoin(patients, eq(patients.id, outboundMessages.patientId))
      // Randevu taşındıysa eski saatin bağlantısı geçersizdir.
      .where(and(eq(outboundMessages.token, token), eq(outboundMessages.status, 'GONDERILDI'), eq(outboundMessages.slotAt, appointments.startsAt)));
    if (!r) throw new NotFoundException('Bağlantı geçersiz.');
    return r;
  }

  private async log(): Promise<OutboundMessageView[]> {
    const rows = await this.db
      .select({ m: outboundMessages, f: patients.firstName, l: patients.lastName, by: users.fullName })
      .from(outboundMessages).innerJoin(patients, eq(patients.id, outboundMessages.patientId)).leftJoin(users, eq(users.id, outboundMessages.createdById))
      .orderBy(desc(outboundMessages.createdAt)).limit(100);
    return rows.map(({ m, f, l, by }) => ({
      id: m.id, patient: { id: m.patientId, name: `${f} ${l}` }, kind: m.kind as OutboundKind, channel: m.channel, status: m.status as OutboundStatus,
      error: m.error, body: m.body, reply: (m.reply as ReminderReply) ?? null, by, createdAt: m.createdAt.toISOString(),
    }));
  }

  private async lastSent(): Promise<Map<string, string>> {
    const rows = await this.rows<{ patient_id: string; kind: string; at: string }>(sql`
      select patient_id, kind, max(created_at) at from outbound_messages where status = 'GONDERILDI' group by patient_id, kind`);
    return new Map(rows.map((r) => [`${r.patient_id}:${r.kind}`, new Date(r.at).toISOString()]));
  }

  /** Son geliş (gelinen randevu ya da seans), gelecek randevu ve onaylı planda yapılmamış kalem sayısı. */
  private patientRows(): Promise<PatientRow[]> {
    return this.rows<PatientRow>(sql`
      with v as (
        select patient_id, max(d) last_visit from (
          select patient_id, (starts_at at time zone 'Europe/Istanbul')::date d from appointments where status in ('GELDI','ODADA','TAMAMLANDI') and starts_at < now()
          union all select patient_id, date from treatment_sessions
        ) x group by patient_id),
      f as (select distinct patient_id from appointments where starts_at > now() and status in ('PLANLANDI','ONAYLANDI')),
      o as (
        select tp.patient_id, count(*)::int open_items, min(tp.title) open_plan, min((coalesce(tp.decided_at, tp.created_at) at time zone 'Europe/Istanbul')::date) plan_since
        from treatment_plans tp join plan_items pi on pi.option_id = tp.chosen_option_id
        where tp.status = 'ONAYLANDI' and not exists (select 1 from session_items si where si.plan_item_id = pi.id and si.completed)
        group by tp.patient_id)
      select p.id, p.first_name, p.last_name, p.phone, p.marketing_consent iys, p.birth_date::text birth_date, v.last_visit::text last_visit,
             (f.patient_id is not null) has_future, coalesce(o.open_items, 0) open_items, o.open_plan, o.plan_since::text plan_since
      from patients p left join v on v.patient_id = p.id left join f on f.patient_id = p.id left join o on o.patient_id = p.id`);
  }

  private async rows<T>(q: SQL): Promise<T[]> {
    return (await this.db.execute(q)).rows as T[];
  }
}

export const RECALL_KIND_KEYS = Object.keys(RECALL_KINDS) as [RecallKind, ...RecallKind[]];
