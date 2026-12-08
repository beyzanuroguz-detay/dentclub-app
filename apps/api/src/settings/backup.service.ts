import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { BackupStatus } from '@dentclub/shared';
import { execFile } from 'node:child_process';
import { mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { CLINIC_OFFSET, toClinicLocal } from '../common/clinic-time';

const run = promisify(execFile);
const PREFIX = 'dentclub-';
const EXT = '.dump';

/** Bir sonraki "saat H:00" (klinik saati) anı. */
export function nextRun(hour: number, now = new Date()): Date {
  const today = toClinicLocal(now).date;
  let at = new Date(`${today}T${String(hour).padStart(2, '0')}:00:00${CLINIC_OFFSET}`);
  if (at.getTime() <= now.getTime()) at = new Date(at.getTime() + 24 * 60 * 60 * 1000);
  return at;
}

/** Saklanacak sayıdan eski yedek dosyaları (ad sırası = tarih sırası). */
export function filesToPrune(names: string[], keep: number): string[] {
  return names.filter((n) => n.startsWith(PREFIX) && n.endsWith(EXT)).sort().reverse().slice(keep);
}

/**
 * Gecelik yedek: BACKUP_DIR tanımlıysa her gece BACKUP_HOUR'da (varsayılan 03:00)
 * pg_dump ile sıkıştırılmış yedek alır, son BACKUP_KEEP (varsayılan 14) yedeği tutar.
 * Windows'ta pg_dump yolu BACKUP_PG_DUMP ile verilir. Geri yükleme: pg_restore -c -d dentclub <dosya>.
 */
@Injectable()
export class BackupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Yedek');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastError: string | null = null;
  private nextAt: Date | null = null;

  private get dir() {
    return process.env.BACKUP_DIR ? resolve(process.env.BACKUP_DIR) : null;
  }
  private get hour() {
    const h = Number(process.env.BACKUP_HOUR ?? 3);
    return Number.isInteger(h) && h >= 0 && h <= 23 ? h : 3;
  }
  private get keep() {
    const k = Number(process.env.BACKUP_KEEP ?? 14);
    return Number.isInteger(k) && k > 0 ? k : 14;
  }

  onModuleInit() {
    if (this.dir && process.env.NODE_ENV !== 'test' && !process.env.VITEST) this.schedule();
  }
  onModuleDestroy() {
    if (this.timer) clearTimeout(this.timer);
  }

  private schedule() {
    this.nextAt = nextRun(this.hour);
    this.timer = setTimeout(() => {
      void this.run().finally(() => this.schedule());
    }, this.nextAt.getTime() - Date.now());
    this.timer.unref?.();
  }

  async run(): Promise<BackupStatus> {
    const dir = this.dir;
    if (!dir) throw new Error('BACKUP_DIR tanımlı değil.');
    if (this.running) return this.status();
    this.running = true;
    try {
      await mkdir(dir, { recursive: true });
      const { date, time } = toClinicLocal(new Date());
      const file = join(dir, `${PREFIX}${date.replace(/-/g, '')}-${time.slice(0, 5).replace(':', '')}${EXT}`);
      await run(process.env.BACKUP_PG_DUMP || 'pg_dump', ['-Fc', '-f', file, '-d', process.env.DATABASE_URL ?? ''], { timeout: 30 * 60_000 });
      for (const old of filesToPrune(await readdir(dir), this.keep)) await unlink(join(dir, old));
      this.lastError = null;
      this.logger.log(`Yedek alındı: ${file}`);
    } catch (e) {
      this.lastError = e instanceof Error ? e.message.split('\n')[0].replace(/postgres(ql)?:\/\/[^@\s]*@/g, 'postgresql://***@') : String(e);
      this.logger.error(`Yedek alınamadı: ${this.lastError}`);
    } finally {
      this.running = false;
    }
    return this.status();
  }

  async status(): Promise<BackupStatus> {
    const dir = this.dir;
    let last: BackupStatus['last'] = null;
    if (dir) {
      const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.startsWith(PREFIX) && n.endsWith(EXT)).sort();
      const f = names.at(-1);
      if (f) {
        const s = await stat(join(dir, f));
        last = { at: s.mtime.toISOString(), file: f, sizeBytes: s.size };
      }
    }
    return {
      enabled: !!dir, dir, hour: this.hour, keep: this.keep, running: this.running, last, lastError: this.lastError,
      nextAt: dir ? (this.nextAt ?? nextRun(this.hour)).toISOString() : null,
    };
  }
}
