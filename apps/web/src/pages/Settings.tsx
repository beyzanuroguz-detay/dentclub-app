import { TimeInput } from '../components/ui';
import { Portal } from '../components/Portal';
import { ConsentTemplates } from '../components/ConsentTemplates';
import { PriceList } from '../components/PriceList';
import { AccessLog } from '../components/AccessLog';
import { DataImport } from '../components/DataImport';
import { MessageTemplates } from '../components/MessageTemplates';
import { RxTemplates } from '../components/Rx';
import {
  isDoctorRole,
  PERMISSION_LABELS,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  STAFF_ROLE_HINTS,
  STAFF_ROLE_LABELS,
  STAFF_ROLES,
  type ShiftView,
  type StaffRole,
  type StaffUser,
  type StaffUserInput,
} from '@dentclub/shared';
import { Check, Clock, KeyRound, Minus, Pencil, Plus, ShieldCheck, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { Avatar } from '../components/Avatar';
import { phone as fmtPhone } from '../format';
import { useSession } from '../session';
import './settings.css';

const DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

/** "Pzt–Cmt 09:00–18:00" gibi kısa vardiya özeti. */
export function shiftSummary(shifts: ShiftView[]): string {
  if (!shifts.length) return '—';
  const groups = new Map<string, number[]>();
  for (const s of shifts) {
    const k = `${s.startsAt}–${s.endsAt}`;
    groups.set(k, [...(groups.get(k) ?? []), s.weekday]);
  }
  return [...groups]
    .map(([time, days]) => {
      days.sort((a, b) => a - b);
      const contiguous = days.every((d, i) => i === 0 || d === days[i - 1] + 1);
      const label = days.length > 2 && contiguous ? `${SHORT[days[0] - 1]}–${SHORT[days.at(-1)! - 1]}` : days.map((d) => SHORT[d - 1]).join(', ');
      return `${label} ${time}`;
    })
    .join(' · ');
}

const TABS = [
  { id: 'kullanicilar', label: 'Kullanıcılar' },
  { id: 'fiyat', label: 'Fiyat listesi' },
  { id: 'onam', label: 'Onam şablonları' },
  { id: 'recete', label: 'Reçete şablonları' },
  { id: 'yetki', label: 'Yetkiler' },
  { id: 'log', label: 'Erişim logu' },
  { id: 'mesaj', label: 'Mesajlar' },
  { id: 'aktarim', label: 'Aktarım ve yedek' },
] as const;

export function Settings({ toneOf, onChanged }: { toneOf(id: string): number | null; onChanged(): void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('kullanicilar');
  return (
    <section className="page settings">
      <header className="page-head">
        <div>
          <h1>Ayarlar</h1>
          <p>Kullanıcılar, roller ve klinik ayarları. Yalnız yöneticiler görür.</p>
        </div>
        <div className="seg" role="group" aria-label="Ayar bölümü">
          {TABS.map((t) => (
            <button key={t.id} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
      </header>
      {tab === 'kullanicilar' ? (
        <Users toneOf={toneOf} onChanged={onChanged} />
      ) : tab === 'fiyat' ? (
        <PriceList />
      ) : tab === 'onam' ? (
        <ConsentTemplates />
      ) : tab === 'recete' ? (
        <RxTemplates />
      ) : tab === 'yetki' ? (
        <PermissionMatrix />
      ) : tab === 'log' ? (
        <AccessLog />
      ) : tab === 'mesaj' ? (
        <MessageTemplates />
      ) : (
        <DataImport />
      )}
    </section>
  );
}

/** Rol × yetki tablosu (DENT-2 kararı; kaynak packages/shared/src/roles.ts). Salt okunur. */
function PermissionMatrix() {
  return (
    <div className="glass card">
      <div className="card-head">
        <div>
          <h2>Yetki matrisi</h2>
          <span className="muted">Rollerin yetkileri klinik kararıyla sabittir; kişiye rol Kullanıcılar sekmesinden verilir. Fiyat ve indirim yalnız yönetici hekimdedir.</span>
        </div>
      </div>
      <div className="table-wrap">
        <table className="appt-table perm-table">
          <thead><tr><th>Yetki</th>{STAFF_ROLES.map((r) => <th key={r}>{STAFF_ROLE_LABELS[r]}</th>)}</tr></thead>
          <tbody>
            {PERMISSIONS.map((p) => (
              <tr key={p}>
                <td>{PERMISSION_LABELS[p]}</td>
                {STAFF_ROLES.map((r) => (
                  <td key={r}>{ROLE_PERMISSIONS[r].includes(p) ? <Check className="yes" size={15} strokeWidth={2} aria-label="var" /> : <Minus className="no" size={14} strokeWidth={1.5} aria-label="yok" />}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Users({ toneOf, onChanged }: { toneOf(id: string): number | null; onChanged(): void }) {
  const { user } = useSession();
  const [list, setList] = useState<StaffUser[] | null>(null);
  const [edit, setEdit] = useState<StaffUser | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = () => api.users().then(setList, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const admins = list?.filter((u) => u.role === 'YONETICI' && u.active).length ?? 0;

  return (
    <div className="glass card">
      <div className="card-head">
        <div>
          <h2>Kullanıcılar</h2>
          <span className="muted">{list ? `${list.filter((u) => u.active).length} aktif · ${admins} yönetici` : 'Yükleniyor…'}</span>
        </div>
        <button className="btn primary small" onClick={() => setEdit('new')}><Plus size={14} strokeWidth={1.5} />Kullanıcı ekle</button>
      </div>
      {error && <div className="alert" role="alert">{error}</div>}

      <div className="table-wrap">
        <table className="appt-table users-table">
          <thead>
            <tr><th>Kullanıcı</th><th>Rol</th><th>Vardiya</th><th>Telefon</th><th>Durum</th><th /></tr>
          </thead>
          <tbody>
            {list?.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'off'}>
                <td>
                  <span className="who">
                    <Avatar name={u.fullName} tone={isDoctorRole(u.role) ? toneOf(u.id) : null} />
                    <span>
                      <strong>{u.fullName}</strong>{u.id === user?.id && <span className="badge tiny accent">Siz</span>}
                      <small className="muted block">{u.email}</small>
                    </span>
                  </span>
                </td>
                <td><span className={`badge tiny role-${u.role}`}>{u.role === 'YONETICI' && <ShieldCheck size={12} strokeWidth={1.75} />}{STAFF_ROLE_LABELS[u.role]}</span></td>
                <td className="num">{isDoctorRole(u.role) ? shiftSummary(u.shifts) : <span className="muted">Vardiya tutulmaz</span>}</td>
                <td className="num">{u.phone ? fmtPhone(u.phone) : <span className="muted">—</span>}</td>
                <td><span className={`badge tiny ${u.active ? 'ok' : 'warn'}`}>{u.active ? 'Aktif' : 'Pasif'}</span></td>
                <td>
                  <button className="icon-btn small plain" onClick={() => setEdit(u)} aria-label={`${u.fullName} düzenle`}><Pencil size={14} strokeWidth={1.5} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {edit && (
        <UserDialog
          initial={edit === 'new' ? null : edit}
          self={edit !== 'new' && edit.id === user?.id}
          onClose={() => setEdit(null)}
          onToast={setToast}
          onSaved={(u, isNew) => {
            setEdit(null);
            setToast(isNew ? `${u.fullName} eklendi. İlk şifresini kendisine iletin.` : `${u.fullName} güncellendi.`);
            load();
            onChanged();
          }}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

type DayRow = { on: boolean; startsAt: string; endsAt: string };
const toRows = (shifts: ShiftView[]): DayRow[] =>
  DAYS.map((_, i) => {
    const s = shifts.find((x) => x.weekday === i + 1);
    return s ? { on: true, startsAt: s.startsAt, endsAt: s.endsAt } : { on: false, startsAt: '09:00', endsAt: '18:00' };
  });

const PRESETS: { label: string; days: number[]; from: string; to: string }[] = [
  { label: 'Gündüz Pzt–Cmt', days: [1, 2, 3, 4, 5, 6], from: '09:00', to: '18:00' },
  { label: 'Gece her gün', days: [1, 2, 3, 4, 5, 6, 7], from: '18:00', to: '00:00' },
];

function UserDialog({
  initial,
  self,
  onClose,
  onSaved,
  onToast,
}: {
  initial: StaffUser | null;
  self: boolean;
  onClose(): void;
  onSaved(u: StaffUser, isNew: boolean): void;
  onToast(m: string): void;
}) {
  const [fullName, setFullName] = useState(initial?.fullName ?? '');
  const [email, setEmail] = useState(initial?.email ?? '');
  const [phone, setPhone] = useState(initial?.phone ? fmtPhone(initial.phone) : '');
  const [role, setRole] = useState<StaffRole | ''>(initial?.role ?? '');
  const [active, setActive] = useState(initial?.active ?? true);
  const [rows, setRows] = useState<DayRow[]>(() => toRows(initial?.shifts ?? []));
  const [password, setPassword] = useState('');
  const [newPw, setNewPw] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const doctor = role !== '' && isDoctorRole(role);

  const setRow = (i: number, patch: Partial<DayRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    const input: StaffUserInput = {
      fullName,
      email,
      phone: phone || null,
      role: role as StaffRole,
      active,
      shifts: doctor ? rows.flatMap((r, i) => (r.on ? [{ weekday: i + 1, startsAt: r.startsAt, endsAt: r.endsAt }] : [])) : [],
      ...(initial ? {} : { password }),
    };
    try {
      onSaved(initial ? await api.updateUser(initial.id, input) : await api.createUser(input), !initial);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(Object.fromEntries(err.fields.map((f) => [f.field.split('.')[0], f.message])));
        setError(err.message);
      } else setError('Kaydedilemedi.');
      setBusy(false);
    }
  }

  async function reset() {
    if (!initial) return;
    try {
      await api.resetPassword(initial.id, newPw);
      setNewPw('');
      onToast(`${initial.fullName} için yeni şifre kaydedildi.`);
    } catch (err) {
      setErrors({ newPw: err instanceof ApiError ? err.fields[0]?.message ?? err.message : 'Kaydedilemedi.' });
    }
  }

  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <form className="dialog wide" onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="ud-title" noValidate>
          <header>
            <h2 id="ud-title">{initial ? 'Kullanıcıyı düzenle' : 'Yeni kullanıcı'}</h2>
            <button type="button" className="icon-btn small" onClick={onClose} aria-label="Kapat"><X size={16} strokeWidth={1.5} /></button>
          </header>
          {error && <div className="alert" role="alert">{error}</div>}

          <fieldset className="na-section">
            <legend>Kişi</legend>
            <div className="grid2">
              <F id="ud-name" label="Ad soyad (hekimde “Dt.” ile)" err={errors.fullName}><input id="ud-name" value={fullName} onChange={(e) => setFullName(e.target.value)} /></F>
              <F id="ud-email" label="E-posta (giriş adı)" err={errors.email}><input id="ud-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></F>
              <F id="ud-phone" label="Telefon (isteğe bağlı)" err={errors.phone}><input id="ud-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></F>
              {!initial && (
                <F id="ud-pw" label="İlk şifre (en az 8 karakter)" err={errors.password}>
                  <input id="ud-pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
                </F>
              )}
            </div>
          </fieldset>

          <fieldset className="na-section">
            <legend>Rol</legend>
            {self && <p className="muted" style={{ margin: 0 }}>Kendi rolünüzü değiştiremez, hesabınızı pasifleştiremezsiniz.</p>}
            <div className="role-grid" role="radiogroup" aria-label="Rol">
              {STAFF_ROLES.map((r) => (
                <label key={r} className={`role-card ${role === r ? 'on' : ''} ${self && r !== 'YONETICI' ? 'disabled' : ''}`}>
                  <input type="radio" name="role" value={r} checked={role === r} disabled={self && r !== 'YONETICI'} onChange={() => setRole(r)} />
                  <strong>{STAFF_ROLE_LABELS[r]}</strong>
                  <small>{STAFF_ROLE_HINTS[r]}</small>
                </label>
              ))}
            </div>
            {errors.role && <span className="err">{errors.role}</span>}
            <label className="check inline">
              <input type="checkbox" checked={active} disabled={self} onChange={(e) => setActive(e.target.checked)} />
              <span>Hesap aktif <small className="muted">(pasif kullanıcı giriş yapamaz; geçmiş kayıtları silinmez)</small></span>
            </label>
          </fieldset>

          {doctor && (
            <fieldset className="na-section">
              <legend><Clock size={12} strokeWidth={1.75} /> Vardiya</legend>
              <p className="muted" style={{ margin: 0 }}>Takvimde bu saatler açılır; vardiya dışına yalnız acil randevu verilir. 00:00 = gece yarısı.</p>
              <div className="row">
                {PRESETS.map((p) => (
                  <button key={p.label} type="button" className="btn small" onClick={() => setRows(DAYS.map((_, i) => ({ on: p.days.includes(i + 1), startsAt: p.from, endsAt: p.to })))}>{p.label}</button>
                ))}
              </div>
              <div className="shift-grid">
                {DAYS.map((d, i) => (
                  <div key={d} className={`shift-row ${rows[i].on ? '' : 'off'}`}>
                    <label className="check inline"><input type="checkbox" checked={rows[i].on} onChange={(e) => setRow(i, { on: e.target.checked })} /><span>{d}</span></label>
                    <TimeInput aria-label={`${d} başlangıç`} value={rows[i].startsAt} disabled={!rows[i].on} onChange={(e) => setRow(i, { startsAt: e.target.value })} />
                    <span className="muted">–</span>
                    <TimeInput aria-label={`${d} bitiş`} value={rows[i].endsAt} disabled={!rows[i].on} onChange={(e) => setRow(i, { endsAt: e.target.value })} />
                  </div>
                ))}
              </div>
              {errors.shifts && <span className="err">{errors.shifts}</span>}
            </fieldset>
          )}

          {initial && (
            <fieldset className="na-section">
              <legend><KeyRound size={12} strokeWidth={1.75} /> Şifre sıfırla</legend>
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <F id="ud-npw" label="Yeni şifre (en az 8 karakter)" err={errors.newPw}>
                  <input id="ud-npw" type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
                </F>
                <button type="button" className="btn" disabled={!newPw} onClick={reset}>Şifreyi kaydet</button>
              </div>
            </fieldset>
          )}

          <footer className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button className="btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : initial ? 'Kaydet' : 'Kullanıcıyı ekle'}</button>
          </footer>
        </form>
      </div>
    </Portal>
  );
}

function F({ id, label, err, children }: { id: string; label: string; err?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {err && <span className="err">{err}</span>}
    </div>
  );
}
