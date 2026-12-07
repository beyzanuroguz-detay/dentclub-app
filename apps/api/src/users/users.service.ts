import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { isDoctorRole, STAFF_ROLES, type StaffUser } from '@dentclub/shared';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthUser } from '../auth/decorators';
import { hashPassword } from '../auth/password';
import { AccessLogService } from '../common/access-log.service';
import { Database, DB } from '../db/db.module';
import { shifts, users } from '../db/schema';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Saat SS:DD biçiminde olmalı');
const toMin = (t: string) => (t === '00:00' ? 24 * 60 : Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)));

const shiftSchema = z
  .object({ weekday: z.number().int().min(1).max(7), startsAt: hhmm, endsAt: hhmm })
  .refine((s) => toMin(s.endsAt) > toMin(s.startsAt), { message: 'Vardiya bitişi başlangıçtan sonra olmalı', path: ['endsAt'] });

export const passwordSchema = z.string().min(8, 'Şifre en az 8 karakter olmalı').max(128);

const base = z.object({
  fullName: z.string().trim().min(3, 'Ad soyad gerekli'),
  email: z.email('E-posta geçersiz').transform((v) => v.trim().toLowerCase()),
  phone: z
    .string()
    .nullish()
    .transform((v) => (v ? v.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '') : null))
    .refine((v) => v === null || v.length === 10, 'Telefon 10 haneli olmalı'),
  role: z.enum(STAFF_ROLES, { message: 'Rol seçilmeli' }),
  active: z.boolean().default(true),
  shifts: z.array(shiftSchema).max(21).default([]),
});

const shiftsValid = (v: z.infer<typeof base>, ctx: z.RefinementCtx) => {
  const list = [...v.shifts].sort((a, b) => a.weekday - b.weekday || toMin(a.startsAt) - toMin(b.startsAt));
  for (let i = 1; i < list.length; i++) {
    if (list[i].weekday === list[i - 1].weekday && toMin(list[i].startsAt) < toMin(list[i - 1].endsAt)) {
      ctx.addIssue({ code: 'custom', path: ['shifts'], message: 'Aynı gün içinde vardiyalar çakışıyor' });
    }
  }
};

export const createUserSchema = base.extend({ password: passwordSchema }).superRefine(shiftsValid);
export const updateUserSchema = base.superRefine(shiftsValid);
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

@Injectable()
export class UsersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
  ) {}

  /** Personel listesi, vardiyalarıyla. (Hasta hesapları ayrı tabloda olacak: DENT-20.) */
  async list(): Promise<StaffUser[]> {
    const rows = await this.db
      .select()
      .from(users)
      .orderBy(sql`${users.active} desc`, sql`array_position(array['YONETICI','HEKIM','GECE_HEKIMI','ASISTAN']::role[], ${users.role})`, asc(users.fullName));
    const sh = rows.length
      ? await this.db.select().from(shifts).where(inArray(shifts.userId, rows.map((r) => r.id))).orderBy(asc(shifts.weekday), asc(shifts.startsAt))
      : [];
    return rows.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      phone: u.phone,
      role: u.role as StaffUser['role'],
      active: u.active,
      shifts: sh.filter((s) => s.userId === u.id).map((s) => ({ weekday: s.weekday, startsAt: s.startsAt.slice(0, 5), endsAt: s.endsAt.slice(0, 5) })),
      createdAt: u.createdAt.toISOString(),
    }));
  }

  async create(input: CreateUserInput, actor: AuthUser): Promise<StaffUser> {
    await this.assertEmailFree(input.email);
    const id = await this.db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ fullName: input.fullName, email: input.email, phone: input.phone, role: input.role, active: input.active, passwordHash: await hashPassword(input.password) })
        .returning({ id: users.id });
      await this.writeShifts(tx, u.id, input.role, input.shifts);
      return u.id;
    });
    await this.accessLog.log({ userId: actor.id, action: 'kullanici:olustur', detail: `${input.email} (${input.role})` });
    return this.get(id);
  }

  async update(id: string, input: UpdateUserInput, actor: AuthUser): Promise<StaffUser> {
    const [current] = await this.db.select().from(users).where(eq(users.id, id));
    if (!current) throw new NotFoundException('Kullanıcı bulunamadı.');
    if (id === actor.id && (!input.active || input.role !== 'YONETICI')) {
      throw new BadRequestException('Kendi hesabınızı pasifleştiremez ya da yöneticilikten çıkaramazsınız.');
    }
    const losesAdmin = current.role === 'YONETICI' && current.active && (input.role !== 'YONETICI' || !input.active);
    if (losesAdmin) {
      const [{ n }] = await this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(users)
        .where(and(eq(users.role, 'YONETICI'), eq(users.active, true), ne(users.id, id)));
      if (n === 0) throw new BadRequestException('Klinikte en az bir aktif yönetici kalmalı.');
    }
    await this.assertEmailFree(input.email, id);
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ fullName: input.fullName, email: input.email, phone: input.phone, role: input.role, active: input.active }).where(eq(users.id, id));
      await tx.delete(shifts).where(eq(shifts.userId, id));
      await this.writeShifts(tx, id, input.role, input.shifts);
    });
    const changes = [
      current.role !== input.role ? `rol ${current.role} → ${input.role}` : null,
      current.active !== input.active ? (input.active ? 'aktifleştirildi' : 'pasifleştirildi') : null,
    ].filter(Boolean);
    await this.accessLog.log({ userId: actor.id, action: 'kullanici:guncelle', detail: `${input.email}${changes.length ? ': ' + changes.join(', ') : ''}` });
    return this.get(id);
  }

  async resetPassword(id: string, password: string, actor: AuthUser): Promise<void> {
    const r = await this.db
      .update(users)
      .set({ passwordHash: await hashPassword(password) })
      .where(eq(users.id, id))
      .returning({ email: users.email });
    if (!r.length) throw new NotFoundException('Kullanıcı bulunamadı.');
    await this.accessLog.log({ userId: actor.id, action: 'kullanici:sifre-sifirla', detail: r[0].email });
  }

  private async get(id: string): Promise<StaffUser> {
    return (await this.list()).find((u) => u.id === id)!;
  }

  private async assertEmailFree(email: string, exceptId?: string) {
    const [d] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, email), exceptId ? ne(users.id, exceptId) : undefined));
    if (d) throw new ConflictException('Bu e-posta ile kayıtlı bir kullanıcı var.');
  }

  /** Asistanın vardiyası tutulmaz; hekim rollerinde takvim bu vardiyalara göre açılır. */
  private async writeShifts(tx: Pick<Database, 'insert'>, userId: string, role: string, list: UpdateUserInput['shifts']) {
    if (!isDoctorRole(role) || !list.length) return;
    await tx.insert(shifts).values(list.map((s) => ({ userId, weekday: s.weekday, startsAt: s.startsAt, endsAt: s.endsAt })));
  }
}
