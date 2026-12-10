/** DENT-24: periodontal ölçüm tablosu (diş başına 6 yüzey). */

export const PERIO_SITES = ['DB', 'B', 'MB', 'DL', 'L', 'ML'] as const;
export type PerioSite = (typeof PERIO_SITES)[number];
export const PERIO_SITE_LABELS: Record<PerioSite, string> = {
  DB: 'Distobukkal', B: 'Bukkal', MB: 'Meziobukkal', DL: 'Distolingual', L: 'Lingual', ML: 'Meziolingual',
};
/** Ölçüm tablosu sırası: hastanın sağından soluna, üst ve alt çene. */
export const PERIO_UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const PERIO_LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
export const PERIO_TEETH = [...PERIO_UPPER, ...PERIO_LOWER];

export interface PerioSiteData {
  /** Cep derinliği (mm) */
  pd: number | null;
  /** Dişeti çekilmesi (mm); negatif = dişeti büyümesi */
  rec: number | null;
  bop: boolean;
  plaque: boolean;
  sup: boolean;
}
export interface PerioTooth {
  missing: boolean;
  mobility: number | null;
  furcation: number | null;
  sites: Partial<Record<PerioSite, PerioSiteData>>;
  note?: string | null;
}
/** Anahtar FDI diş numarası (metin). */
export type PerioTeeth = Record<string, PerioTooth>;

export interface PerioSummary {
  measuredSites: number;
  meanPd: number | null;
  bopPct: number | null;
  plaquePct: number | null;
  sites4: number;
  sites6: number;
  maxCal: number | null;
  missing: number;
  stage: PerioStage;
}
export type PerioStage = 'YOK' | 'EVRE_1' | 'EVRE_2' | 'EVRE_3';
export const PERIO_STAGES: Record<PerioStage, string> = {
  YOK: 'Ataşman kaybı yok', EVRE_1: 'Evre I (KAK 1–2 mm)', EVRE_2: 'Evre II (KAK 3–4 mm)', EVRE_3: 'Evre III/IV (KAK ≥5 mm)',
};

export interface PerioExamInput { note?: string | null; teeth: PerioTeeth }
export interface PerioExamView {
  id: string;
  at: string;
  doctor: { id: string; name: string };
  note: string | null;
  teeth: PerioTeeth;
  summary: PerioSummary;
}

export const emptySite = (): PerioSiteData => ({ pd: null, rec: null, bop: false, plaque: false, sup: false });
export const emptyPerioTooth = (): PerioTooth => ({ missing: false, mobility: null, furcation: null, sites: {} });

/** Klinik ataşman kaybı = cep derinliği + çekilme. */
export const cal = (s: PerioSiteData): number | null => (s.pd == null ? null : s.pd + (s.rec ?? 0));

const round1 = (n: number) => Math.round(n * 10) / 10;

export function perioSummary(teeth: PerioTeeth): PerioSummary {
  let n = 0, pdSum = 0, bop = 0, plaque = 0, sites4 = 0, sites6 = 0, missing = 0;
  let maxCal: number | null = null;
  for (const t of Object.values(teeth)) {
    if (t.missing) { missing++; continue; }
    for (const s of Object.values(t.sites)) {
      if (!s || s.pd == null) continue;
      n++;
      pdSum += s.pd;
      if (s.bop) bop++;
      if (s.plaque) plaque++;
      if (s.pd >= 4) sites4++;
      if (s.pd >= 6) sites6++;
      const c = cal(s);
      if (c != null && (maxCal == null || c > maxCal)) maxCal = c;
    }
  }
  const pct = (x: number) => (n ? Math.round((x / n) * 100) : null);
  const stage: PerioStage = maxCal == null || maxCal < 1 ? 'YOK' : maxCal <= 2 ? 'EVRE_1' : maxCal <= 4 ? 'EVRE_2' : 'EVRE_3';
  return { measuredSites: n, meanPd: n ? round1(pdSum / n) : null, bopPct: pct(bop), plaquePct: pct(plaque), sites4, sites6, maxCal, missing, stage };
}

/** Geçersiz alan varsa { yol, mesaj } listesi döner. */
export function validatePerio(teeth: PerioTeeth): { field: string; message: string }[] {
  const f: { field: string; message: string }[] = [];
  const keys = Object.keys(teeth);
  if (!keys.length) f.push({ field: 'teeth', message: 'En az bir diş ölçülmeli' });
  const int = (v: number | null, lo: number, hi: number) => v == null || (Number.isInteger(v) && v >= lo && v <= hi);
  for (const k of keys) {
    const t = teeth[k];
    const p = `teeth.${k}`;
    if (!PERIO_TEETH.includes(Number(k))) { f.push({ field: p, message: `${k} ölçüm tablosunda yok` }); continue; }
    if (!int(t.mobility, 0, 3)) f.push({ field: `${p}.mobility`, message: 'Mobilite 0–3 olmalı' });
    if (!int(t.furcation, 0, 3)) f.push({ field: `${p}.furcation`, message: 'Furkasyon 0–3 olmalı' });
    for (const [site, s] of Object.entries(t.sites ?? {})) {
      if (!PERIO_SITES.includes(site as PerioSite)) { f.push({ field: `${p}.${site}`, message: 'Geçersiz yüzey' }); continue; }
      if (!s) continue;
      if (!int(s.pd, 0, 15)) f.push({ field: `${p}.${site}.pd`, message: 'Cep derinliği 0–15 mm olmalı' });
      if (!int(s.rec, -5, 15)) f.push({ field: `${p}.${site}.rec`, message: 'Çekilme −5…15 mm olmalı' });
    }
  }
  return f;
}
