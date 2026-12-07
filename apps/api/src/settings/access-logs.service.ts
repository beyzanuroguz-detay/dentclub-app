import { Inject, Injectable } from '@nestjs/common';
import type { AccessLogPage } from '@dentclub/shared';
import { and, count, desc, eq, gte, ilike, like, lt, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { clinicDayRange } from '../common/clinic-time';
import { Database, DB } from '../db/db.module';
import { accessLogs, patients, users } from '../db/schema';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih YYYY-MM-DD olmalı').optional();
export const accessLogQuerySchema = z.object({
  userId: z.uuid().optional(),
  patientId: z.uuid().optional(),
  q: z.string().trim().max(60).optional(),
  action: z.string().regex(/^[a-z-]+$/).optional(),
  from: day,
  to: day,
  page: z.coerce.number().int().min(1).default(1),
});
export type AccessLogQueryParsed = z.infer<typeof accessLogQuerySchema>;

const PAGE = 50;

/** Ayarlar > Erişim logu (KVKK): kim, hangi hasta kaydına, ne zaman, ne yaptı. Yalnız log:oku. */
@Injectable()
export class AccessLogsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly log: AccessLogService,
  ) {}

  async list(q: AccessLogQueryParsed, actor: AuthUser): Promise<AccessLogPage> {
    const where: SQL[] = [];
    if (q.userId) where.push(eq(accessLogs.userId, q.userId));
    if (q.patientId) where.push(eq(accessLogs.patientId, q.patientId));
    if (q.action) where.push(like(accessLogs.action, `${q.action}:%`));
    if (q.from) where.push(gte(accessLogs.at, clinicDayRange(q.from).from));
    if (q.to) where.push(lt(accessLogs.at, clinicDayRange(q.to).to));
    if (q.q) {
      const t = `%${q.q.replace(/[%_]/g, '')}%`;
      where.push(or(ilike(patients.firstName, t), ilike(patients.lastName, t), ilike(sql`${patients.firstName} || ' ' || ${patients.lastName}`, t))!);
    }
    const cond = where.length ? and(...where) : undefined;
    const [rows, [{ n }]] = await Promise.all([
      this.db
        .select({
          id: accessLogs.id, at: accessLogs.at, action: accessLogs.action, detail: accessLogs.detail,
          userId: users.id, userName: users.fullName, patientId: patients.id, first: patients.firstName, last: patients.lastName,
        })
        .from(accessLogs)
        .leftJoin(users, eq(users.id, accessLogs.userId))
        .leftJoin(patients, eq(patients.id, accessLogs.patientId))
        .where(cond)
        .orderBy(desc(accessLogs.at))
        .limit(PAGE)
        .offset((q.page - 1) * PAGE),
      this.db.select({ n: count() }).from(accessLogs).leftJoin(patients, eq(patients.id, accessLogs.patientId)).where(cond),
    ]);
    // Logu görüntülemek de iz bırakır (hasta filtresi varsa o hastaya bağlanır)
    await this.log.log({ userId: actor.id, patientId: q.patientId ?? null, action: 'log:goruntule', detail: q.page > 1 ? `sayfa ${q.page}` : undefined });
    return {
      items: rows.map((r) => ({
        id: r.id,
        at: r.at.toISOString(),
        action: r.action,
        detail: r.detail,
        user: r.userId ? { id: r.userId, name: r.userName! } : null,
        patient: r.patientId ? { id: r.patientId, name: `${r.first} ${r.last}` } : null,
      })),
      total: Number(n),
      page: q.page,
      pageSize: PAGE,
    };
  }
}
