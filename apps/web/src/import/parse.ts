import { IMPORT_FIELDS, type ImportKind } from '@dentclub/shared';
import { unzipSync, strFromU8 } from 'fflate';

/** Dosyadan okunan tablo: ilk satır başlık. */
export interface Table {
  headers: string[];
  rows: string[][];
}

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const texts = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => decode(m[1])).join('');

function toTable(all: string[][]): Table {
  const rows = all.filter((r) => r.some((c) => c.trim()));
  if (rows.length < 2) throw new Error('Dosyada başlık satırı ve en az bir veri satırı olmalı.');
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => (r[i] ?? '').trim());
  return { headers: pad(rows[0]), rows: rows.slice(1).map(pad) };
}

/** CSV / sekmeli metin. Ayraç ilk satırdan seçilir (; , sekme). */
export function parseCsv(text: string): Table {
  const first = text.split(/\r?\n/, 1)[0];
  const sep = ['\t', ';', ','].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); out.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return toTable(out);
}

const colIndex = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** .xlsx: ilk çalışma sayfası. */
export function parseXlsx(bytes: Uint8Array): Table {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'xl/sharedStrings.xml' || f.name.startsWith('xl/worksheets/sheet') });
  const shared = files['xl/sharedStrings.xml'] ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1], 't')) : [];
  const sheet = Object.keys(files).filter((n) => /sheet\d+\.xml$/.test(n)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  if (!sheet) throw new Error('Excel dosyasında sayfa bulunamadı.');
  const xml = strFromU8(files[sheet]);
  const out: string[][] = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1].match(/r="([A-Z]+\d+)"/)?.[1];
      const type = c[1].match(/t="(\w+)"/)?.[1];
      const body = c[2] ?? '';
      const v = body.match(/<v>([^<]*)<\/v>/)?.[1] ?? '';
      const val = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr' ? texts(body, 't') : decode(v);
      row[ref ? colIndex(ref) : row.length] = val;
    }
    out.push(Array.from(row, (x) => x ?? ''));
  }
  return toTable(out);
}

/** .docx: en çok satırı olan tablo. */
export function parseDocx(bytes: Uint8Array): Table {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' });
  const xml = files['word/document.xml'] ? strFromU8(files['word/document.xml']) : '';
  const tables = [...xml.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>/g)].map((t) =>
    [...t[1].matchAll(/<w:tr[ >]([\s\S]*?)<\/w:tr>/g)].map((r) => [...r[1].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((c) => texts(c[1], 'w:t'))),
  );
  if (!tables.length) throw new Error('Word dosyasında tablo bulunamadı. Verileri tablo olarak girin.');
  return toTable(tables.sort((a, b) => b.length - a.length)[0]);
}

export async function parseFile(file: File): Promise<Table> {
  const ext = file.name.toLowerCase().split('.').pop();
  if (ext === 'xls' || ext === 'doc') throw new Error('Eski Office biçimi. Dosyayı Excel/Word\'de açıp "Farklı kaydet" ile .xlsx / .docx olarak kaydedin.');
  if (ext === 'csv' || ext === 'txt' || ext === 'tsv') return parseCsv(await file.text());
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (ext === 'xlsx') return parseXlsx(bytes);
  if (ext === 'docx') return parseDocx(bytes);
  throw new Error('Desteklenen biçimler: .xlsx, .docx, .csv');
}

const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/[:*]/g, '').replace(/\s+/g, ' ').trim();

/** Başlıkları alanlara eşler (alan → sütun no, yoksa -1). Bir sütun tek alana gider. */
export function autoMap(headers: string[], kind: ImportKind): Record<string, number> {
  const used = new Set<number>();
  const map: Record<string, number> = {};
  for (const f of IMPORT_FIELDS[kind]) {
    const i = headers.findIndex((h, j) => !used.has(j) && (f.aliases.includes(norm(h)) || norm(h) === norm(f.label)));
    map[f.key] = i;
    if (i >= 0) used.add(i);
  }
  return map;
}

const DATE_KEYS = new Set(['tarih', 'dogumTarihi']);
/** Excel seri tarihini (45000) ve gün kesrini (0.395) metne çevirir. */
function excelValue(key: string, v: string): string {
  if (DATE_KEYS.has(key) && /^\d{4,5}(\.\d+)?$/.test(v)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 86400000);
    return `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
  }
  if (key === 'saat' && /^0?\.\d+$/.test(v)) {
    const m = Math.round(Number(v) * 1440);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  }
  return v;
}

/** Eşlenmiş satırlar; satır no dosyadaki satırdır (başlık = 1). Boş satırlar atlanır. */
export function mapRows(table: Table, map: Record<string, number>): { row: number; values: Record<string, string> }[] {
  return table.rows
    .map((r, i) => ({
      row: i + 2,
      values: Object.fromEntries(Object.entries(map).filter(([, c]) => c >= 0 && r[c]).map(([k, c]) => [k, excelValue(k, r[c])])),
    }))
    .filter((r) => Object.keys(r.values).length > 0);
}
