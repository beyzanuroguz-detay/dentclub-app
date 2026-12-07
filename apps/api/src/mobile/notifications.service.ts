import { Inject, Injectable, Logger } from '@nestjs/common';
import type { NotificationKind, NotificationPage } from '@dentclub/shared';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import webpush from 'web-push';
import { Database, DB } from '../db/db.module';
import { notifications, pushSubscriptions } from '../db/schema';

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

/**
 * Hekim bildirimleri (HM-03). Her bildirim kayda geçer (uygulama içi liste);
 * VAPID anahtarları tanımlıysa hekimin telefonuna web push olarak da gider.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Bildirim');
  private readonly pushReady: boolean;

  constructor(@Inject(DB) private readonly db: Database) {
    const pub = process.env.VAPID_PUBLIC_KEY;
    const priv = process.env.VAPID_PRIVATE_KEY;
    this.pushReady = !!(pub && priv);
    if (this.pushReady) webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:bilgi@dentclub.local', pub!, priv!);
  }

  get publicKey(): string | null {
    return this.pushReady ? process.env.VAPID_PUBLIC_KEY! : null;
  }

  /** Bildirimi yazar ve (varsa) push gönderir. Hata iş akışını durdurmaz. */
  async notify(userId: string, n: { kind: NotificationKind; title: string; body: string; link?: string | null }): Promise<void> {
    try {
      await this.db.insert(notifications).values({ userId, kind: n.kind, title: n.title, body: n.body, link: n.link ?? null });
      if (this.pushReady) await this.push(userId, n);
    } catch (e) {
      this.logger.warn(`Bildirim gönderilemedi: ${(e as Error).message}`);
    }
  }

  private async push(userId: string, n: { title: string; body: string; link?: string | null }) {
    const subs = await this.db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    const payload = JSON.stringify({ title: n.title, body: n.body, link: n.link ?? null });
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 });
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          // Süresi dolmuş abonelik silinir
          if (code === 404 || code === 410) await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
          else this.logger.warn(`Push hatası (${code ?? '?'})`);
        }
      }),
    );
  }

  async list(userId: string, limit = 50): Promise<NotificationPage> {
    const rows = await this.db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(limit);
    return {
      unread: await this.unread(userId),
      items: rows.map((r) => ({ id: r.id, kind: r.kind as NotificationKind, title: r.title, body: r.body, link: r.link, readAt: r.readAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() })),
    };
  }

  async unread(userId: string): Promise<number> {
    const [r] = await this.db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return r.n;
  }

  /** ids verilmezse hepsi okundu olur. */
  async markRead(userId: string, ids?: string[]): Promise<NotificationPage> {
    const where = [eq(notifications.userId, userId), isNull(notifications.readAt)];
    if (ids?.length) where.push(inArray(notifications.id, ids));
    await this.db.update(notifications).set({ readAt: new Date() }).where(and(...where));
    return this.list(userId);
  }

  async subscribe(userId: string, s: PushSubscriptionInput): Promise<void> {
    await this.db
      .insert(pushSubscriptions)
      .values({ userId, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh: s.keys.p256dh, auth: s.keys.auth } });
  }

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    await this.db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
  }
}
