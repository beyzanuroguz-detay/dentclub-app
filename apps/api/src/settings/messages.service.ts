import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DEFAULT_CHANNELS, MESSAGE_CHANNELS, MESSAGE_EVENTS, NO_DOCTOR_IN_MESSAGE, adIssues, isDoctorRole, namesDoctor, unknownMessageVars, type ChannelSettings, type MessageTemplate } from '@dentclub/shared';
import { and, asc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { Database, DB } from '../db/db.module';
import { clinicSettings, messageTemplates, users } from '../db/schema';

const keys = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

export const messageTemplateSchema = z.object({
  event: z.enum(keys(MESSAGE_EVENTS), { message: 'Olay seçilmeli' }),
  channel: z.enum(keys(MESSAGE_CHANNELS), { message: 'Kanal seçilmeli' }),
  title: z.string().trim().min(3, 'Başlık gerekli').max(80),
  body: z
    .string()
    .trim()
    .min(10, 'Mesaj metni gerekli')
    .max(1000, 'Mesaj en fazla 1000 karakter olabilir')
    .superRefine((b, ctx) => {
      const bad = unknownMessageVars(b);
      if (bad.includes('hekim')) ctx.addIssue({ code: 'custom', message: NO_DOCTOR_IN_MESSAGE });
      else if (bad.length) ctx.addIssue({ code: 'custom', message: `Tanımsız değişken: ${bad.map((k) => `{${k}}`).join(', ')}` });
      for (const m of adIssues(b)) ctx.addIssue({ code: 'custom', message: `Reklam yasağı: ${m}` });
    }),
  active: z.boolean().default(true),
});
export type MessageTemplateParsed = z.infer<typeof messageTemplateSchema>;

export const channelSettingsSchema = z
  .object({
    clinicName: z.string().trim().min(2, 'Klinik adı gerekli').max(60),
    sms: z.object({ enabled: z.boolean(), sender: z.string().trim().max(11, 'SMS başlığı en fazla 11 karakter') }),
    whatsapp: z.object({ enabled: z.boolean(), number: z.string().trim().transform((v) => v.replace(/\D/g, '')) }),
    eposta: z.object({ enabled: z.boolean(), from: z.string().trim() }),
    reminderHours: z.number().int().min(1, 'En az 1 saat').max(72, 'En fazla 72 saat'),
  })
  .superRefine((v, ctx) => {
    if (v.sms.enabled && v.sms.sender.length < 3) ctx.addIssue({ code: 'custom', path: ['sms', 'sender'], message: 'SMS başlığı gerekli' });
    if (v.whatsapp.enabled && v.whatsapp.number.length < 10) ctx.addIssue({ code: 'custom', path: ['whatsapp', 'number'], message: 'WhatsApp numarası gerekli' });
    if (v.eposta.enabled && !z.email().safeParse(v.eposta.from).success) ctx.addIssue({ code: 'custom', path: ['eposta', 'from'], message: 'Gönderen e-posta geçersiz' });
  });

const view = (t: typeof messageTemplates.$inferSelect): MessageTemplate => ({
  id: t.id, event: t.event as MessageTemplate['event'], channel: t.channel, title: t.title, body: t.body, active: t.active, updatedAt: t.updatedAt.toISOString(),
});

/** Mesaj şablonları ve kanal ayarları. Gönderim (SMS/WhatsApp sağlayıcısı) DENT-16 ile bağlanır. */
@Injectable()
export class MessagesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly log: AccessLogService,
  ) {}

  async templates(): Promise<MessageTemplate[]> {
    const rows = await this.db.select().from(messageTemplates).orderBy(asc(messageTemplates.event), asc(messageTemplates.title));
    return rows.map(view);
  }

  async save(input: MessageTemplateParsed, actor: AuthUser, id?: string): Promise<MessageTemplate> {
    const dup = await this.db
      .select({ id: messageTemplates.id })
      .from(messageTemplates)
      .where(id ? and(eq(messageTemplates.title, input.title), ne(messageTemplates.id, id)) : eq(messageTemplates.title, input.title));
    if (dup.length) throw new ConflictException('Bu başlıkla bir şablon zaten var.');
    if (namesDoctor(input.body, await this.doctorNames())) {
      throw new BadRequestException({ message: NO_DOCTOR_IN_MESSAGE, fields: [{ field: 'body', message: NO_DOCTOR_IN_MESSAGE }] });
    }
    let row;
    if (id) {
      [row] = await this.db.update(messageTemplates).set(input).where(eq(messageTemplates.id, id)).returning();
      if (!row) throw new NotFoundException('Şablon bulunamadı.');
    } else {
      [row] = await this.db.insert(messageTemplates).values(input).returning();
    }
    await this.log.log({ userId: actor.id, action: id ? 'mesaj:sablon-guncelle' : 'mesaj:sablon-ekle', detail: input.title });
    return view(row);
  }

  async doctorNames(): Promise<string[]> {
    const rows = await this.db.select({ name: users.fullName, role: users.role }).from(users);
    return rows.filter((r) => isDoctorRole(r.role)).map((r) => r.name);
  }

  async channels(): Promise<ChannelSettings> {
    const [row] = await this.db.select().from(clinicSettings).where(eq(clinicSettings.key, 'kanallar'));
    const v = (row?.value ?? {}) as Partial<ChannelSettings>;
    return { ...DEFAULT_CHANNELS, ...v, sms: { ...DEFAULT_CHANNELS.sms, ...v.sms }, whatsapp: { ...DEFAULT_CHANNELS.whatsapp, ...v.whatsapp }, eposta: { ...DEFAULT_CHANNELS.eposta, ...v.eposta } };
  }

  async saveChannels(input: ChannelSettings, actor: AuthUser): Promise<ChannelSettings> {
    await this.db
      .insert(clinicSettings)
      .values({ key: 'kanallar', value: input })
      .onConflictDoUpdate({ target: clinicSettings.key, set: { value: input, updatedAt: new Date() } });
    await this.log.log({ userId: actor.id, action: 'mesaj:kanal-guncelle' });
    return this.channels();
  }
}
