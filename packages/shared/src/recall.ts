import type { AppointmentStatus, MessageChannel, MessageEvent } from './api';

// ── Tedavi sonu, kontrol ve hatırlatmalar (DENT-17, T-01…T-04) ─────────

/** Hatırlatma türleri. Randevu hatırlatması otomatik; listeler asistan tarafından gönderilir (kontrol ve doğum günü ayrıca otomatik). */
export const RECALL_KINDS = {
  KONTROL_HATIRLATMA: '6 aylık kontrol',
  YARIM_TEDAVI: 'Yarım kalan tedavi',
  UZUN_SURE: 'Uzun süredir gelmeyen',
  DOGUM_GUNU: 'Doğum günü',
} as const satisfies Partial<Record<MessageEvent, string>>;
export type RecallKind = keyof typeof RECALL_KINDS;
export type OutboundKind = RecallKind | 'RANDEVU_HATIRLATMA' | 'RANDEVU_DEGISIKLIK';
/** Saat değişikliği mesajı bu kadar bekler; bu sürede yeniden taşınırsa yalnız son saat bildirilir. */
export const RESCHEDULE_DELAY_MIN = 10;
/** Randevunun onay bağlantısı taşıyan mesajları. */
export const APPOINTMENT_MESSAGE_KINDS: OutboundKind[] = ['RANDEVU_HATIRLATMA', 'RANDEVU_DEGISIKLIK'];
/** Klinik kendi şablonunu eklemediyse kullanılan metin. Hastaya giden mesajda fiyat olmaz. */
export const RESCHEDULE_TEMPLATE = 'Sayın {hasta}, randevunuz {tarih} {saat} olarak değişti. Onaylamak ya da ertelemek için: {link} {klinik}';

/** Kurallar (gün/ay). */
export const RECALL_RULES = {
  /** Son gelişten bu kadar ay sonra kontrol listesine girer. */
  kontrolAy: 6,
  /** Son gelişten bu kadar ay sonra "uzun süredir gelmeyen" sayılır (kontrol listesinden çıkar). */
  uzunSureAy: 12,
  /** Onaylı planında yapılmamış kalem olan, bu kadar gündür gelmeyen hasta yarım kalan listesine girer. */
  yarimGun: 30,
  /** Aynı türde mesaj aynı hastaya bu kadar gün içinde tekrar gitmez. */
  tekrarGun: 30,
  /** Doğum günü ve kontrol mesajları klinik saatiyle bu saatten sonra gider. */
  gonderimSaati: 10,
} as const;

export const OUTBOUND_STATUS = { GONDERILDI: 'Gönderildi', ATLANDI: 'Gönderilmedi', HATA: 'Hata', BEKLIYOR: 'Gönderilecek' } as const;
export type OutboundStatus = keyof typeof OUTBOUND_STATUS;

export interface RecallCandidate {
  patient: { id: string; name: string; phone: string };
  kind: RecallKind;
  /** Son geliş (YYYY-MM-DD) */
  lastVisit: string | null;
  /** Ör. "2 kalem yapılmadı · İmplant" */
  detail: string | null;
  /** Ticari ileti (İYS) izni */
  iys: boolean;
  /** Bu türde son başarılı gönderim */
  lastSentAt: string | null;
}

export interface UpcomingReminder {
  appointmentId: string;
  patient: { id: string; name: string };
  doctor: string;
  startsAt: string;
  status: AppointmentStatus;
  sentAt: string | null;
  messageStatus: OutboundStatus | null;
  reply: ReminderReply | null;
  /** Hastaya giden bağlantının anahtarı (hasta telefonla yanıt verirse personel bağlantıyı açabilir) */
  token: string | null;
}

export interface OutboundMessageView {
  id: string;
  patient: { id: string; name: string };
  kind: OutboundKind;
  channel: MessageChannel | null;
  status: OutboundStatus;
  error: string | null;
  body: string | null;
  reply: ReminderReply | null;
  by: string | null;
  createdAt: string;
}

export interface RecallOverview {
  /** T-01: hatırlatma penceresindeki randevular */
  upcoming: UpcomingReminder[];
  /** T-02: listeler */
  lists: Record<RecallKind, RecallCandidate[]>;
  /** T-03: son gönderimler */
  log: OutboundMessageView[];
}

export interface RecallSendResult {
  sent: number;
  skipped: { name: string; reason: string }[];
}

export type ReminderReply = 'ONAY' | 'ERTELE';

/** T-04: hastanın bağlantıdan gördüğü sayfa (oturumsuz). */
export interface PublicReminderView {
  firstName: string;
  startsAt: string;
  clinicName: string;
  reply: ReminderReply | null;
  /** Randevu geçti/iptal: yanıt verilemez */
  closed: boolean;
}

/**
 * Sağlık hizmetlerinde reklam yasağı: hastaya giden mesajda indirim/oran, fiyat, üstünlük iddiası,
 * "ücretsiz" gibi ifadeler ve yorum/puan isteği olmaz (klinik kararı: yorum isteği yok, doğum gününde oran yok).
 */
const AD_RULES: [RegExp, string][] = [
  [/%|\byüzde\b/iu, 'Oran (%) yazılamaz'],
  [/indirim|kampanya|fırsat|promosyon/iu, 'İndirim/kampanya ifadesi kullanılamaz'],
  [/ücretsiz|bedava|hediye çeki/iu, '"Ücretsiz" gibi ifadeler kullanılamaz'],
  [/fiyat|ücret|₺|\btl\b|\blira\b/iu, 'Fiyat/tutar yazılamaz'],
  [/en iyi|en uygun|en ucuz|garanti|uzman kadro|1 numara/iu, 'Üstünlük ya da garanti iddiası olamaz'],
  [/yorum|puan|değerlendir|google/iu, 'Yorum/puan isteği olamaz'],
];
export function adIssues(body: string): string[] {
  return AD_RULES.filter(([re]) => re.test(body.toLocaleLowerCase('tr'))).map(([, m]) => m);
}

/** 'YYYY-MM-DD' + n ay (ay sonu taşmaz). */
export function addMonthsIso(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

/** Doğum günü bugün mü? 29 Şubat doğumlular artık olmayan yıllarda 28 Şubat'ta. */
export function isBirthday(birthDate: string | null, today: string): boolean {
  if (!birthDate) return false;
  const md = birthDate.slice(5, 10);
  const t = today.slice(5, 10);
  if (md === t) return true;
  const y = Number(today.slice(0, 4));
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return md === '02-29' && !leap && t === '02-28';
}

/** Son gelişe göre kontrol/uzun süre sınıfı (gelecek randevusu olan hasta hiçbir listeye girmez). */
export function visitBucket(lastVisit: string | null, today: string): 'KONTROL_HATIRLATMA' | 'UZUN_SURE' | null {
  if (!lastVisit) return null;
  if (lastVisit <= addMonthsIso(today, -RECALL_RULES.uzunSureAy)) return 'UZUN_SURE';
  if (lastVisit <= addMonthsIso(today, -RECALL_RULES.kontrolAy)) return 'KONTROL_HATIRLATMA';
  return null;
}
