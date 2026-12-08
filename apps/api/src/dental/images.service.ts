import { BadRequestException, Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { IMAGE_MAX_BYTES, IMAGE_MIME, type ImageKind, type ImageSource, type PatientImageView } from '@dentclub/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { AuthUser } from '../auth/decorators';
import { AccessLogService } from '../common/access-log.service';
import { Database, DB } from '../db/db.module';
import { patientImages, patients, users } from '../db/schema';
import type { ImageMetaParsed } from './dental.schema';

export interface UploadedFileLike {
  buffer: Buffer;
  mimetype: string;
  size: number;
  originalname: string;
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Dosyanın gerçekten resim olduğunu baştaki imzadan anlar (uzantıya ya da tarayıcının söylediğine güvenmez). */
export function sniffImage(buf: Buffer): string | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

@Injectable()
export class ImagesService implements OnModuleInit {
  readonly dir = resolve(process.env.UPLOAD_DIR ?? 'uploads');

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly accessLog: AccessLogService,
  ) {}

  async onModuleInit() {
    await mkdir(this.dir, { recursive: true });
  }

  async list(patientId: string, user: AuthUser, tooth?: number): Promise<PatientImageView[]> {
    await this.assertPatient(patientId);
    const rows = await this.db
      .select({ i: patientImages, by: users.fullName })
      .from(patientImages)
      .leftJoin(users, eq(users.id, patientImages.createdById))
      .where(and(eq(patientImages.patientId, patientId), tooth ? sql`${tooth} = any(${patientImages.teeth})` : undefined))
      .orderBy(desc(patientImages.takenAt), desc(patientImages.createdAt));
    await this.accessLog.log({ userId: user.id, patientId, action: 'goruntu:listele', detail: tooth ? `diş ${tooth}` : undefined });
    return rows.map(({ i, by }) => this.view(i, by));
  }

  async upload(patientId: string, file: UploadedFileLike | undefined, meta: ImageMetaParsed, user: AuthUser): Promise<PatientImageView> {
    await this.assertPatient(patientId);
    if (!file) throw new BadRequestException('Dosya seçilmedi.');
    if (file.size > IMAGE_MAX_BYTES) throw new BadRequestException('Dosya 25 MB sınırını aşıyor.');
    const mime = sniffImage(file.buffer);
    if (!mime || !(IMAGE_MIME as readonly string[]).includes(mime)) {
      throw new BadRequestException('Yalnız JPG, PNG ya da WEBP yüklenebilir. Cihaz yazılımından bu biçimlerde dışa aktarın.');
    }
    const storageKey = `${randomUUID()}.${EXT[mime]}`;
    await writeFile(join(this.dir, storageKey), file.buffer, { flag: 'wx' });
    try {
      const [row] = await this.db
        .insert(patientImages)
        .values({ patientId, kind: meta.kind, source: meta.source, teeth: meta.teeth, takenAt: meta.takenAt, note: meta.note, storageKey, mime, bytes: file.size, createdById: user.id })
        .returning();
      await this.accessLog.log({ userId: user.id, patientId, action: 'goruntu:yukle', detail: `${meta.kind} ${meta.takenAt}` });
      return this.view(row, user.fullName);
    } catch (e) {
      await unlink(join(this.dir, storageKey)).catch(() => {});
      throw e;
    }
  }

  /** Dosya yalnız yetkili istekle okunur; her açılış loglanır. */
  async file(id: string, user: AuthUser) {
    const [row] = await this.db.select().from(patientImages).where(eq(patientImages.id, id));
    if (!row) throw new NotFoundException('Görüntü bulunamadı.');
    await this.accessLog.log({ userId: user.id, patientId: row.patientId, action: 'goruntu:ac', detail: row.kind });
    const path = join(this.dir, row.storageKey);
    await access(path).catch(() => {
      throw new NotFoundException('Görüntü dosyası sunucuda bulunamadı.');
    });
    return { stream: createReadStream(path), mime: row.mime, bytes: row.bytes };
  }

  private view(i: typeof patientImages.$inferSelect, by: string | null): PatientImageView {
    return {
      id: i.id,
      kind: i.kind as ImageKind,
      source: i.source as ImageSource,
      teeth: i.teeth,
      takenAt: i.takenAt,
      note: i.note,
      mime: i.mime,
      bytes: i.bytes,
      by,
      createdAt: i.createdAt.toISOString(),
    };
  }

  private async assertPatient(id: string) {
    const [p] = await this.db.select({ id: patients.id }).from(patients).where(eq(patients.id, id));
    if (!p) throw new NotFoundException('Hasta bulunamadı.');
  }
}
