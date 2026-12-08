import { Inject, Injectable } from '@nestjs/common';
import { Database, DB } from '../db/db.module';
import { accessLogs } from '../db/schema';

/** KVKK erişim izi: hasta verisine dokunan her işlem buraya yazılır. */
@Injectable()
export class AccessLogService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async log(entry: { userId: string | null; patientId?: string | null; action: string; detail?: string }): Promise<void> {
    await this.db.insert(accessLogs).values({
      userId: entry.userId,
      patientId: entry.patientId ?? null,
      action: entry.action,
      detail: entry.detail,
    });
  }
}
