import { Select } from './ui';
import { IMPORT_FIELDS, IMPORT_KINDS, type BackupStatus, type ImportKind, type ImportResult } from '@dentclub/shared';
import { DatabaseBackup, FileUp } from 'lucide-react';
import { type ChangeEvent, useEffect, useMemo, useState } from 'react';
import { api, ApiError, IS_DEMO } from '../api';
import { autoMap, mapRows, parseFile, type Table } from '../import/parse';

const HINT: Record<ImportKind, string> = {
  HASTA: 'Önce hastaları aktarın; randevu, plan ve bakiye hastayı TC ya da telefondan bulur. Aynı TC ya da aynı telefon + ad soyad varsa satır atlanır.',
  RANDEVU: 'Hekim adı ya da e-postası Kullanıcılar listesindekiyle eşleşmeli. Geçmiş tarihli randevular "tamamlandı" olarak işlenir.',
  PLAN: 'Aynı hasta, hekim ve plan başlığındaki satırlar tek planda toplanır. Durum sütununda "onay" geçen planlar onaylı aktarılır.',
  BAKIYE: 'Borç artı, alacak eksi yazılır (örn. 1.250,50). Sıfır bakiyeler atlanır. Ödeme modülü bu tutarı açılış bakiyesi alır.',
};

/** Ayarlar > Veri aktarımı (X-06) ve gecelik yedek. */
export function DataImport() {
  const [kind, setKind] = useState<ImportKind>('HASTA');
  const [file, setFile] = useState<string | null>(null);
  const [table, setTable] = useState<Table | null>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fields = IMPORT_FIELDS[kind];
  const rows = useMemo(() => (table ? mapRows(table, map) : []), [table, map]);
  const missing = fields.filter((f) => f.required && (map[f.key] ?? -1) < 0 && !(kind === 'HASTA' && (f.key === 'ad' || f.key === 'soyad') && map.adSoyad >= 0));
  const needsPatientKey = kind !== 'HASTA' && ['tc', 'telefon'].every((k) => (map[k] ?? -1) < 0);

  function reset(k: ImportKind = kind) {
    setKind(k);
    setResult(null);
    setError(null);
    if (table) setMap(autoMap(table.headers, k));
  }
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setError(null);
    setResult(null);
    try {
      const t = await parseFile(f);
      setTable(t);
      setFile(f.name);
      setMap(autoMap(t.headers, kind));
    } catch (err) {
      setTable(null);
      setFile(null);
      setError(err instanceof Error ? err.message : 'Dosya okunamadı.');
    }
  }
  async function send(dryRun: boolean) {
    setBusy(true);
    setError(null);
    try {
      setResult(await api.importRows(kind, rows, dryRun));
    } catch (err) {
      setError(err instanceof ApiError ? err.fields[0]?.message ?? err.message : 'Aktarılamadı.');
    }
    setBusy(false);
  }

  return (
    <>
      <div className="glass card">
        <div className="card-head">
          <div>
            <h2>Veri aktarımı</h2>
            <span className="muted">Excel (.xlsx), Word tablosu (.docx) ya da CSV. İlk satır başlık olmalı. Önce "Kontrol et" ile deneyin; hiçbir şey yazılmaz.</span>
          </div>
        </div>
        <div className="seg" role="group" aria-label="Aktarım türü">
          {(Object.keys(IMPORT_KINDS) as ImportKind[]).map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => reset(k)}>{IMPORT_KINDS[k]}</button>
          ))}
        </div>
        <p className="muted small">{HINT[kind]}</p>
        <label className="btn import-pick">
          <FileUp size={14} strokeWidth={1.5} />{file ? `${file} · ${table?.rows.length ?? 0} satır · değiştir` : 'Dosya seç'}
          <input type="file" accept=".xlsx,.docx,.csv,.txt,.xls,.doc" onChange={pick} hidden />
        </label>
        {error && <div className="alert" role="alert">{error}</div>}

        {table && (
          <>
            <h3 className="sub">Sütun eşleştirme</h3>
            <div className="map-grid">
              {fields.map((f) => (
                <div key={f.key} className="field">
                  <label htmlFor={`map-${f.key}`}>{f.label}{f.required && ' *'}</label>
                  <Select id={`map-${f.key}`} value={map[f.key] ?? -1} onChange={(e) => { setMap({ ...map, [f.key]: Number(e.target.value) }); setResult(null); }}>
                    <option value={-1}>— yok —</option>
                    {table.headers.map((h, i) => <option key={i} value={i}>{h || `Sütun ${i + 1}`}</option>)}
                  </Select>
                </div>
              ))}
            </div>
            {(missing.length > 0 || needsPatientKey) && (
              <p className="err">{[missing.length ? `Eşlenmesi gereken: ${missing.map((f) => f.label).join(', ')}` : '', needsPatientKey ? 'Hastayı bulmak için TC ya da telefon sütunu gerekli' : ''].filter(Boolean).join(' · ')}</p>
            )}
            <div className="table-wrap">
              <table className="appt-table import-preview">
                <thead><tr><th>Satır</th>{fields.filter((f) => map[f.key] >= 0).map((f) => <th key={f.key}>{f.label}</th>)}</tr></thead>
                <tbody>
                  {rows.slice(0, 5).map((r) => (
                    <tr key={r.row}><td className="num">{r.row}</td>{fields.filter((f) => map[f.key] >= 0).map((f) => <td key={f.key}>{r.values[f.key] ?? ''}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer className="row" style={{ justifyContent: 'flex-end' }}>
              <span className="muted">{rows.length} satır{rows.length > 5 ? ' (ilk 5 gösteriliyor)' : ''}</span>
              <button className="btn" disabled={busy || !rows.length || missing.length > 0 || needsPatientKey} onClick={() => send(true)}>Kontrol et</button>
              <button className="btn primary" disabled={busy || !result?.dryRun || result.created === 0} onClick={() => send(false)}>{busy ? 'Çalışıyor…' : `${result?.dryRun ? result.created : ''} satırı aktar`.trim()}</button>
            </footer>
          </>
        )}

        {result && (
          <div className={`import-result ${result.errors.length || result.conflicts.length ? 'has-err' : ''}`} role="status">
            <strong>{result.dryRun ? 'Kontrol sonucu' : IS_DEMO ? 'Aktarıldı (önizlemede kayıt yazılmaz)' : 'Aktarım tamamlandı'}</strong>
            <span>{result.total} satır · {result.dryRun ? 'aktarılacak' : 'eklendi'} {result.created} · zaten kayıtlı / boş {result.skipped} · hatalı {result.errors.length}{result.conflicts.length > 0 && ` · çakışan ${result.conflicts.length}`}</span>
            {result.errors.length > 0 && (
              <ul>{result.errors.slice(0, 50).map((e) => <li key={e.row}><span className="num">Satır {e.row}</span> {e.message}</li>)}{result.errors.length > 50 && <li className="muted">… ve {result.errors.length - 50} satır daha</li>}</ul>
            )}
            {result.dryRun && result.errors.length > 0 && <small className="muted">Hatalı satırlar aktarılmaz. Dosyayı düzeltip tekrar seçebilir ya da hatasız satırları şimdi aktarabilirsiniz.</small>}
            {result.conflicts.length > 0 && (
              <>
                <strong>Şu kayıtlar çakışıyor</strong>
                <ul>{result.conflicts.slice(0, 200).map((c) => <li key={c.row}><span className="num">Satır {c.row}</span> {c.message}</li>)}{result.conflicts.length > 200 && <li className="muted">… ve {result.conflicts.length - 200} satır daha</li>}</ul>
                <small className="muted">{result.dryRun ? 'Aktarırsanız bu satırlar da eklenir.' : 'Bu satırlar da eklendi.'} Takvimden taşıyarak düzeltebilirsiniz.</small>
              </>
            )}
          </div>
        )}
      </div>
      <Backup />
    </>
  );
}

const dt = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });

function Backup() {
  const [s, setS] = useState<BackupStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.backupStatus().then(setS, (e) => setError(e.message));
  }, []);
  async function now() {
    setBusy(true);
    setError(null);
    try {
      setS(await api.backupNow());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Yedek alınamadı.');
    }
    setBusy(false);
  }
  return (
    <div className="glass card">
      <div className="card-head">
        <div>
          <h2><DatabaseBackup size={16} strokeWidth={1.5} /> Gecelik yedek</h2>
          <span className="muted">
            {s?.enabled ? `Her gece ${String(s.hour).padStart(2, '0')}:00'da alınır, son ${s.keep} yedek saklanır. Klasör: ${s.dir}` : 'Kapalı. Sunucuda BACKUP_DIR tanımlanınca her gece otomatik yedek alınır.'}
          </span>
        </div>
        <button className="btn small" disabled={busy || !s?.enabled} onClick={now}>{busy ? 'Yedekleniyor…' : 'Şimdi yedek al'}</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      {s?.lastError && <div className="alert" role="alert">Son yedek alınamadı: {s.lastError}</div>}
      {s?.enabled && (
        <dl className="backup-facts">
          <div><dt>Son yedek</dt><dd>{s.last ? `${dt.format(new Date(s.last.at))} · ${(s.last.sizeBytes / 1e6).toFixed(1)} MB` : 'Henüz yok'}</dd></div>
          <div><dt>Sonraki</dt><dd>{s.nextAt ? dt.format(new Date(s.nextAt)) : '—'}</dd></div>
          <div><dt>Dosya</dt><dd className="num">{s.last?.file ?? '—'}</dd></div>
        </dl>
      )}
    </div>
  );
}
