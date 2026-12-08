import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { autoMap, mapRows, parseCsv, parseDocx, parseXlsx } from './parse';

describe('veri aktarımı dosya okuma (DENT-12)', () => {
  it('CSV: ; ayracı, tırnak içi ayraç', () => {
    const t = parseCsv('Ad;Soyad;Telefon\n"Ayşe; Nur";Yılmaz;0532 111 22 33\n\n');
    expect(t.headers).toEqual(['Ad', 'Soyad', 'Telefon']);
    expect(t.rows).toEqual([['Ayşe; Nur', 'Yılmaz', '0532 111 22 33']]);
  });

  it('XLSX: paylaşılan metin, boş hücre, seri tarih', () => {
    const zip = zipSync({
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Hasta</t></si><si><t>Tarih</t></si><si><t>Saat</t></si><si><r><t>Ali </t></r><r><t>Can</t></r></si></sst>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c><c r="C2"><v>0.375</v></c></row><row r="3"><c r="B3"><v>45667</v></c></row></sheetData></worksheet>'),
    });
    const t = parseXlsx(zip);
    expect(t.headers).toEqual(['Hasta', 'Tarih', 'Saat']);
    expect(t.rows[0]).toEqual(['Ali Can', '', '0.375']);
    const m = autoMap(t.headers, 'RANDEVU');
    expect(m).toMatchObject({ adSoyad: 0, tarih: 1, saat: 2, hekim: -1 });
    expect(mapRows(t, m)).toEqual([
      { row: 2, values: { adSoyad: 'Ali Can', saat: '09:00' } },
      { row: 3, values: { tarih: '10.01.2025' } },
    ]);
  });

  it('DOCX: en büyük tablo okunur', () => {
    const tc = (s: string) => `<w:tc><w:p><w:r><w:t>${s}</w:t></w:r></w:p></w:tc>`;
    const tr = (...c: string[]) => `<w:tr>${c.map(tc).join('')}</w:tr>`;
    const xml = `<w:document><w:body><w:tbl>${tr('x')}</w:tbl><w:tbl>${tr('TC', 'Bakiye')}${tr('10000000146', '1.250,50')}${tr('10000000146', '&amp;')}</w:tbl></w:body></w:document>`;
    const t = parseDocx(zipSync({ 'word/document.xml': strToU8(xml) }));
    expect(t.headers).toEqual(['TC', 'Bakiye']);
    expect(t.rows[1]).toEqual(['10000000146', '&']);
    expect(autoMap(t.headers, 'BAKIYE')).toMatchObject({ tc: 0, tutar: 1 });
  });
});
