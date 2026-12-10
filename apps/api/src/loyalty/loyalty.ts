import { BadRequestException, Body, ConflictException, Controller, Get, Inject, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { loyaltyTier, offerSuggestions, pointsFromKurus, type LoyaltyOfferView, type LoyaltyView, type OfferStatus } from '@dentclub/shared';
import { and, desc, eq, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { Database, DB } from '../db/db.module';
import { appointments, loyaltyMoves, loyaltyOffers, patients, payments, users } from '../db/schema';

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });

export const moveSchema = z.object({
  points: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 100_000, 'Puan sıfır olamaz'),
  reason: z.string().trim().min(2, 'Açıklama yazılmalı').max(300),
});
export const offerSchema = z
  .object({
    title: z.string().trim().min(2, 'Teklif başlığı yazılmalı').max(200),
    discountPct: z.number().int().min(1).max(100).nullish().transform((v) => v ?? null),
    discountKurus: z.number().int().positive().nullish().transform((v) => v ?? null),
    points: z.number().int().positive().nullish().transform((v) => v ?? null),
    validUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Geçerlilik tarihi gerekli').refine((d) => d >= today(), 'Geçerlilik tarihi geçmiş olamaz'),
    note: z.string().trim().max(500).nullish().transform((v) => v || null),
  })
  .refine((o) => !(o.discountPct && o.discountKurus), { message: 'Yüzde ya da tutar indiriminden yalnız biri girilir', path: ['discountKurus'] });
export const closeSchema = z.object({ status: z.enum(['KULLANILDI', 'IPTAL']) });

@Injectable()
export class LoyaltyService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async view(patientId: string): Promise<LoyaltyView> {
    const [p] = await this.db.select({ birthDate: patients.birthDate }).from(patients).where(eq(patients.id, patientId));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
    const [{ net }] = await this.db
      .select({ net: sql<number>`coalesce(sum(case when ${payments.refund} then -${payments.amountKurus} else ${payments.amountKurus} end), 0)::int` })
      .from(payments)
      .where(and(eq(payments.patientId, patientId), isNull(payments.cancelledAt)));
    const moves = await this.db
      .select({ m: loyaltyMoves, by: users.fullName })
      .from(loyaltyMoves)
      .innerJoin(users, eq(users.id, loyaltyMoves.createdById))
      .where(eq(loyaltyMoves.patientId, patientId))
      .orderBy(desc(loyaltyMoves.createdAt));
    const offers = await this.db
      .select({ o: loyaltyOffers, by: users.fullName })
      .from(loyaltyOffers)
      .innerJoin(users, eq(users.id, loyaltyOffers.createdById))
      .where(eq(loyaltyOffers.patientId, patientId))
      .orderBy(desc(loyaltyOffers.createdAt));
    const [last] = await this.db
      .select({ at: appointments.startsAt })
      .from(appointments)
      .where(and(eq(appointments.patientId, patientId), eq(appointments.status, 'GELDI'), lt(appointments.startsAt, new Date())))
      .orderBy(desc(appointments.startsAt))
      .limit(1);

    const earned = pointsFromKurus(net);
    const manual = moves.reduce((n, { m }) => n + m.points, 0);
    const bonus = moves.reduce((n, { m }) => n + Math.max(0, m.points), 0);
    const balance = earned + manual;
    const { tier, next } = loyaltyTier(earned + bonus);
    const d = today();
    const monthsSinceVisit = last ? Math.floor((Date.now() - last.at.getTime()) / (30.44 * 86400_000)) : null;
    const birthdayMonth = !!p.birthDate && p.birthDate.slice(5, 7) === d.slice(5, 7);
    return {
      patientId,
      earnedFromPayments: earned,
      manual,
      balance,
      tier,
      next,
      moves: moves.map(({ m, by }) => ({ id: m.id, at: m.createdAt.toISOString(), points: m.points, reason: m.reason, by })),
      offers: offers.map(({ o, by }) => this.offerView(o, by, d)),
      suggestions: offerSuggestions({ tier, balance, birthdayMonth, monthsSinceVisit }),
    };
  }

  async addMove(patientId: string, input: z.infer<typeof moveSchema>, user: AuthUser) {
    const v = await this.view(patientId);
    if (v.balance + input.points < 0) throw new BadRequestException({ message: 'Puan bakiyesi yetersiz.', fields: [{ field: 'points', message: `Bakiye ${v.balance} puan` }] });
    await this.db.insert(loyaltyMoves).values({ patientId, points: input.points, reason: input.reason, createdById: user.id });
    return this.view(patientId);
  }

  async addOffer(patientId: string, input: z.infer<typeof offerSchema>, user: AuthUser) {
    const v = await this.view(patientId);
    if (input.points && v.balance < input.points) throw new BadRequestException({ message: 'Puan bakiyesi yetersiz.', fields: [{ field: 'points', message: `Bakiye ${v.balance} puan` }] });
    await this.db.insert(loyaltyOffers).values({ patientId, ...input, createdById: user.id });
    return this.view(patientId);
  }

  async closeOffer(id: string, status: Exclude<OfferStatus, 'ACIK'>, user: AuthUser) {
    const [o] = await this.db.select().from(loyaltyOffers).where(eq(loyaltyOffers.id, id));
    if (!o) throw new NotFoundException('Teklif bulunamadı.');
    if (o.status !== 'ACIK') throw new ConflictException('Teklif zaten kapatılmış.');
    if (status === 'KULLANILDI' && o.validUntil < today()) throw new ConflictException('Teklifin süresi dolmuş.');
    await this.db.update(loyaltyOffers).set({ status, closedAt: new Date(), closedById: user.id }).where(and(eq(loyaltyOffers.id, id), eq(loyaltyOffers.status, 'ACIK')));
    // Puanla verilen teklif kullanılınca puan düşülür
    const pts = o.points ?? 0;
    if (status === 'KULLANILDI' && pts) {
      const v = await this.view(o.patientId);
      if (v.balance < pts) throw new BadRequestException('Puan bakiyesi yetersiz.');
      await this.db.insert(loyaltyMoves).values({ patientId: o.patientId, points: -pts, reason: `Teklif kullanıldı: ${o.title}`, offerId: o.id, createdById: user.id });
    }
    return this.view(o.patientId);
  }

  private offerView(o: typeof loyaltyOffers.$inferSelect, by: string, d: string): LoyaltyOfferView {
    return {
      id: o.id, title: o.title, discountPct: o.discountPct, discountKurus: o.discountKurus, points: o.points, validUntil: o.validUntil,
      status: o.status as OfferStatus, expired: o.status === 'ACIK' && o.validUntil < d, note: o.note, by, at: o.createdAt.toISOString(), closedAt: o.closedAt?.toISOString() ?? null,
    };
  }
}

/** Sadakat: görmek odeme:oku; puan ve teklif işlemleri odeme:yaz. */
@Controller()
export class LoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @RequirePermission('odeme:oku')
  @Get('patients/:id/loyalty')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.loyalty.view(id);
  }

  @RequirePermission('odeme:yaz')
  @Post('patients/:id/loyalty/moves')
  move(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(moveSchema)) body: z.infer<typeof moveSchema>, @CurrentUser() user: AuthUser) {
    return this.loyalty.addMove(id, body, user);
  }

  @RequirePermission('odeme:yaz')
  @Post('patients/:id/loyalty/offers')
  offer(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(offerSchema)) body: z.infer<typeof offerSchema>, @CurrentUser() user: AuthUser) {
    return this.loyalty.addOffer(id, body, user);
  }

  @RequirePermission('odeme:yaz')
  @Post('loyalty-offers/:id/close')
  close(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(closeSchema)) body: z.infer<typeof closeSchema>, @CurrentUser() user: AuthUser) {
    return this.loyalty.closeOffer(id, body.status, user);
  }
}
