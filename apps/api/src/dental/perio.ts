import { BadRequestException, Body, Controller, Get, Inject, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { PERIO_SITES, perioSummary, validatePerio, type PerioExamView, type PerioTeeth } from '@dentclub/shared';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuthUser, CurrentUser, RequirePermission } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { ZodPipe } from '../common/zod.pipe';
import { Database, DB } from '../db/db.module';
import { patients, perioExams, users } from '../db/schema';

const num = z.number().nullable().default(null);
const site = z.object({ pd: num, rec: num, bop: z.boolean().default(false), plaque: z.boolean().default(false), sup: z.boolean().default(false) });
const toothSchema = z.object({
  missing: z.boolean().default(false),
  mobility: num,
  furcation: num,
  sites: z.partialRecord(z.enum(PERIO_SITES), site).default({}),
  note: z.string().trim().max(300).nullish().transform((v) => v || null),
});
export const perioSchema = z.object({
  note: z.string().trim().max(2000).nullish().transform((v) => v || null),
  teeth: z.record(z.string(), toothSchema),
});
type PerioParsed = z.infer<typeof perioSchema>;

@Injectable()
export class PerioService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
  ) {}

  async list(patientId: string, user: AuthUser): Promise<PerioExamView[]> {
    await this.assertPatient(patientId);
    const rows = await this.db
      .select({ e: perioExams, name: users.fullName })
      .from(perioExams)
      .innerJoin(users, eq(users.id, perioExams.doctorId))
      .where(eq(perioExams.patientId, patientId))
      .orderBy(desc(perioExams.createdAt));
    await this.accessLog.log({ userId: user.id, patientId, action: 'perio:goruntule' });
    return rows.map(({ e, name }) => this.view(e, name));
  }

  async create(patientId: string, input: PerioParsed, user: AuthUser): Promise<PerioExamView> {
    await this.assertPatient(patientId);
    const teeth = input.teeth as PerioTeeth;
    const fields = validatePerio(teeth);
    if (fields.length) throw new BadRequestException({ message: 'Girilen bilgiler geçersiz.', fields });
    const [e] = await this.db.insert(perioExams).values({ patientId, doctorId: user.id, teeth, note: input.note }).returning();
    return this.view(e, user.fullName);
  }

  private view(e: typeof perioExams.$inferSelect, name: string): PerioExamView {
    const teeth = e.teeth as PerioTeeth;
    return { id: e.id, at: e.createdAt.toISOString(), doctor: { id: e.doctorId, name }, note: e.note, teeth, summary: perioSummary(teeth) };
  }

  private async assertPatient(id: string) {
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, id));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
  }
}

/** Periodontal tablo: görmek hasta:oku, kaydetmek yalnız hekim (seans:onayla). */
@Controller('patients/:id/perio')
export class PerioController {
  constructor(private readonly perio: PerioService) {}

  @RequirePermission('hasta:oku')
  @Get()
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.perio.list(id, user);
  }

  @RequirePermission('seans:onayla')
  @Post()
  create(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(perioSchema)) body: PerioParsed, @CurrentUser() user: AuthUser) {
    return this.perio.create(id, body, user);
  }
}
