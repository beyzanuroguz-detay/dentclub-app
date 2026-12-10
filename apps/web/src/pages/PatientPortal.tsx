import {
  APPOINTMENT_STATUS_LABELS, EMPTY_ANAMNESIS, PLAN_STATUS_LABELS, REQUEST_PARTS, REQUEST_STATUS_LABELS,
  type AnamnesisData, type AppointmentRequestInput, type PortalAftercare, type PortalConsents, type PortalHome, type PortalPlan, type RequestPart,
} from '@dentclub/shared';
import { CalendarCheck, CalendarClock, LogOut } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, ApiError, IS_DEMO } from '../api';
import { AnamnesisForm } from '../components/Anamnesis';
import { type PadHandle, SignaturePad } from '../components/Consents';
import { DateInput, Select } from '../components/ui';
import { addDays, clinicDate } from '../format';
import './portal.css';

/** HP-01…HP-07 Hasta portalı (#hasta) ve web sitesi randevu formu (#hasta/talep). Personel oturumundan bağımsızdır. */
const errText = (e: unknown) => (e instanceof ApiError ? e.fields[0]?.message ?? e.message : 'İşlem tamamlanamadı.');
const when = (iso: string) => new Date(iso).toLocaleString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const day = (iso: string) => new Date(iso).toLocaleDateString('tr-TR', { dateStyle: 'long', timeZone: 'Europe/Istanbul' });

export function PatientPortal({ sub }: { sub?: string }) {
  const [inside, setInside] = useState(api.portalSignedIn());
  return (
    <main className="portal">
      {sub === 'talep' ? <PublicRequest /> : inside ? <PortalApp onOut={() => { api.portalLogout(); setInside(false); }} /> : <PortalLogin onIn={() => setInside(true)} />}
    </main>
  );
}

// ── HP-01 giriş ──
function PortalLogin({ onIn }: { onIn(): void }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'tel' | 'kod'>('tel');
  const [choices, setChoices] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(errText(e)); }
    setBusy(false);
  }
  const send = (e?: FormEvent) => { e?.preventDefault(); run(async () => { await api.portalRequestCode(phone); setStep('kod'); }); };
  const verify = (e: FormEvent | null, patientId?: string) => {
    e?.preventDefault();
    run(async () => {
      const r = await api.portalVerify(phone, code, patientId);
      if (r.choices) setChoices(r.choices); else onIn();
    });
  };

  return (
    <div className="glass card portal-narrow">
      <h1>Hasta girişi</h1>
      {error && <div className="alert" role="alert">{error}</div>}
      {choices ? (
        <>
          <p className="muted">Bu numaraya birden çok hasta kayıtlı. Kimin bilgilerini görmek istiyorsunuz?</p>
          <div className="portal-list">{choices.map((c) => <button key={c.id} className="btn" disabled={busy} onClick={() => verify(null, c.id)}>{c.name}</button>)}</div>
        </>
      ) : step === 'tel' ? (
        <form onSubmit={send} className="portal-form">
          <label>Cep telefonu<input inputMode="tel" autoComplete="tel" placeholder="05XX XXX XX XX" value={phone} onChange={(e) => setPhone(e.target.value)} required /></label>
          <button className="btn primary" disabled={busy}>SMS kodu gönder</button>
          <a className="muted small-link" href="#hasta/talep">Kayıtlı değilim, randevu talebi bırakmak istiyorum</a>
        </form>
      ) : (
        <form onSubmit={(e) => verify(e)} className="portal-form">
          <p className="muted">Kayıtlıysanız {phone} numarasına 6 haneli kod gönderdik.{IS_DEMO && ' Önizlemede kod: 123456.'}</p>
          <label>Kod<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required /></label>
          <button className="btn primary" disabled={busy || code.length !== 6}>Giriş</button>
          <div className="row">
            <button type="button" className="btn small" onClick={() => { setStep('tel'); setCode(''); }}>Numarayı değiştir</button>
            <button type="button" className="btn small" disabled={busy} onClick={() => send()}>Kodu tekrar gönder</button>
          </div>
        </form>
      )}
    </div>
  );
}

// ── HP-03 randevu talebi (portal ve girişsiz) ──
function RequestForm({ home, onSent }: { home: PortalHome | null; onSent(): void }) {
  const [f, setF] = useState<AppointmentRequestInput>({ firstName: '', lastName: '', phone: '', procedureTypeId: null, preferredDate: addDays(clinicDate(), 1), part: 'SABAH', note: '' });
  const procs = home?.procedures ?? [];
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const set = <K extends keyof AppointmentRequestInput>(k: K, v: AppointmentRequestInput[K]) => setF((x) => ({ ...x, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      if (home) await api.portalRequest({ ...f, firstName: undefined, lastName: undefined, phone: undefined });
      else await api.publicRequest(f);
      setDone(true); onSent();
    } catch (x) { setError(errText(x)); }
    setBusy(false);
  }
  if (done) return <p className="ok-text">Talebiniz alındı. Klinik uygun saat için sizi arayacak.</p>;
  return (
    <form className="portal-form" onSubmit={submit}>
      {error && <div className="alert" role="alert">{error}</div>}
      {!home && (
        <div className="grid-2">
          <label>Ad<input value={f.firstName} onChange={(e) => set('firstName', e.target.value)} required /></label>
          <label>Soyad<input value={f.lastName} onChange={(e) => set('lastName', e.target.value)} required /></label>
          <label>Cep telefonu<input inputMode="tel" placeholder="05XX XXX XX XX" value={f.phone} onChange={(e) => set('phone', e.target.value)} required /></label>
        </div>
      )}
      {procs.length > 0 && (
        <label>Ne için?<Select value={f.procedureTypeId ?? ''} onChange={(e) => set('procedureTypeId', e.target.value || null)}><option value="">Bilmiyorum / muayene</option>{procs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></label>
      )}
      <label>Tercih ettiğiniz gün<DateInput min={clinicDate()} max={addDays(clinicDate(), 90)} value={f.preferredDate} onChange={(e) => set('preferredDate', e.target.value)} required /></label>
      <div className="seg" role="group" aria-label="Saat aralığı">
        {(Object.keys(REQUEST_PARTS) as RequestPart[]).map((k) => <button key={k} type="button" aria-pressed={f.part === k} onClick={() => set('part', k)}>{REQUEST_PARTS[k]}</button>)}
      </div>
      <label>Not<textarea rows={3} maxLength={500} value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="Şikâyetiniz, uygun olmadığınız saatler…" /></label>
      <button className="btn primary" disabled={busy}>Talep gönder</button>
      <small className="muted">Talep kesin randevu değildir; klinik sizi arayarak saati netleştirir.</small>
    </form>
  );
}

function PublicRequest() {
  return (
    <div className="glass card portal-narrow">
      <h1>Online randevu talebi</h1>
      <RequestForm home={null} onSent={() => undefined} />
      <a className="muted small-link" href="#hasta">Kayıtlı hastayım, giriş yap</a>
    </div>
  );
}

// ── HP-02…HP-07 ──
type Tab = 'randevu' | 'talep' | 'plan' | 'saglik' | 'onam' | 'bilgi';
const TABS: [Tab, string][] = [['randevu', 'Randevularım'], ['talep', 'Randevu al'], ['plan', 'Tedavi planım'], ['saglik', 'Sağlık formu'], ['onam', 'Onamlar'], ['bilgi', 'Bilgilendirmeler']];

function PortalApp({ onOut }: { onOut(): void }) {
  const [home, setHome] = useState<PortalHome | null>(null);
  const [tab, setTab] = useState<Tab>('randevu');
  const [error, setError] = useState<string | null>(null);
  const load = () => api.portalHome().then(setHome, (e) => { if (e instanceof ApiError && e.status === 401) onOut(); else setError(errText(e)); });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!home) return <div className="glass card portal-narrow">{error ? <div className="alert">{error}</div> : <p className="muted">Yükleniyor…</p>}</div>;
  return (
    <div className="portal-app">
      <header className="portal-head">
        <div><small className="muted">{home.clinicName}</small><h1>Merhaba {home.patient.firstName}</h1></div>
        <button className="btn small" onClick={onOut}><LogOut size={14} /> Çıkış</button>
      </header>
      {(home.todo.anamnesis || home.todo.consents > 0) && (
        <div className="portal-todo">
          {home.todo.anamnesis && <button className="btn small" onClick={() => setTab('saglik')}>Sağlık formunuzu güncelleyin</button>}
          {home.todo.consents > 0 && <button className="btn small" onClick={() => setTab('onam')}>{home.todo.consents} onam imzanızı bekliyor</button>}
        </div>
      )}
      <div className="tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      {error && <div className="alert" role="alert">{error}</div>}
      <section className="glass card">
        {tab === 'randevu' && <Appointments home={home} onHome={setHome} onError={setError} />}
        {tab === 'talep' && <RequestForm home={home} onSent={load} />}
        {tab === 'plan' && <Plans />}
        {tab === 'saglik' && <Health onSaved={load} />}
        {tab === 'onam' && <Consents minor={home.patient.minor} name={`${home.patient.firstName} ${home.patient.lastName}`} onSigned={load} />}
        {tab === 'bilgi' && <Aftercare />}
      </section>
    </div>
  );
}

function Appointments({ home, onHome, onError }: { home: PortalHome; onHome(h: PortalHome): void; onError(m: string | null): void }) {
  const [busy, setBusy] = useState(false);
  const now = Date.now();
  const upcoming = home.appointments.filter((a) => Date.parse(a.startsAt) > now).reverse();
  const past = home.appointments.filter((a) => Date.parse(a.startsAt) <= now);
  async function answer(id: string, r: 'ONAY' | 'ERTELE') {
    setBusy(true); onError(null);
    try { onHome(await api.portalReply(id, r)); } catch (e) { onError(errText(e)); }
    setBusy(false);
  }
  return (
    <>
      <h2>Yaklaşan randevular</h2>
      {!upcoming.length && <p className="muted">Yaklaşan randevunuz yok. "Randevu al" sekmesinden talep bırakabilirsiniz.</p>}
      <ul className="portal-items">
        {upcoming.map((a) => (
          <li key={a.id}>
            <div><strong>{when(a.startsAt)}</strong><small className="muted block">{a.doctor}{a.procedure ? ` · ${a.procedure}` : ''}</small></div>
            <span className="badge">{APPOINTMENT_STATUS_LABELS[a.status]}</span>
            {a.canAnswer && (
              <div className="reminder-actions">
                {a.status !== 'ONAYLANDI' && <button className="btn primary small" disabled={busy} onClick={() => answer(a.id, 'ONAY')}><CalendarCheck size={14} /> Geleceğim</button>}
                <button className="btn small" disabled={busy} onClick={() => answer(a.id, 'ERTELE')}><CalendarClock size={14} /> Ertelemek istiyorum</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {home.requests.length > 0 && (
        <>
          <h2>Randevu taleplerim</h2>
          <ul className="portal-items">
            {home.requests.map((r) => <li key={r.id}><div>{day(r.preferredDate)} · {REQUEST_PARTS[r.part]}<small className="muted block">{r.procedure ?? 'Muayene'}</small></div><span className="badge">{REQUEST_STATUS_LABELS[r.status]}</span></li>)}
          </ul>
        </>
      )}
      {past.length > 0 && (
        <>
          <h2>Geçmiş (son 3 ay)</h2>
          <ul className="portal-items">{past.map((a) => <li key={a.id}><div>{when(a.startsAt)}<small className="muted block">{a.doctor}</small></div><span className="badge">{APPOINTMENT_STATUS_LABELS[a.status]}</span></li>)}</ul>
        </>
      )}
    </>
  );
}

function Plans() {
  const [plans, setPlans] = useState<PortalPlan[] | null>(null);
  useEffect(() => { api.portalPlans().then(setPlans, () => setPlans([])); }, []);
  if (!plans) return <p className="muted">Yükleniyor…</p>;
  if (!plans.length) return <p className="muted">Size sunulmuş bir tedavi planı yok.</p>;
  return (
    <>
      <p className="muted">Ücret bilgisi için kliniğimizle görüşebilirsiniz.</p>
      {plans.map((p) => (
        <article key={p.id} className="portal-plan">
          <h2>{p.title} <span className="badge">{PLAN_STATUS_LABELS[p.status]}</span></h2>
          <small className="muted">{p.doctor}</small>
          {p.options.map((o) => (
            <div key={o.id}>
              {p.options.length > 1 && <h3>Seçenek {o.label}: {o.title}</h3>}
              <ul className="portal-items">
                {o.items.map((i, n) => <li key={n}><div>{i.tooth ? `${i.tooth} · ` : ''}{i.name}{i.qty > 1 ? ` ×${i.qty}` : ''}<small className="muted block">{i.stage}. aşama · {i.sessions} seans{i.note ? ` · ${i.note}` : ''}</small></div></li>)}
              </ul>
            </div>
          ))}
        </article>
      ))}
    </>
  );
}

function Health({ onSaved }: { onSaved(): void }) {
  const [v, setV] = useState<{ data: AnamnesisData | null; at: string | null; due: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { api.portalAnamnesis().then(setV, () => undefined); }, []);
  if (!v) return <p className="muted">Yükleniyor…</p>;
  return (
    <>
      <p>{v.at ? `Son güncelleme: ${day(v.at)}.` : 'Sağlık formunuz henüz doldurulmadı.'} {v.due && <span className="badge">Güncelleme gerekli</span>}</p>
      <p className="muted">Hastalıklarınız, kullandığınız ilaçlar ve alerjileriniz tedavinizin güvenliği için önemlidir. Bilgileriniz yalnız hekiminiz ve kliniğimizce görülür.</p>
      <button className="btn primary" onClick={() => setOpen(true)}>{v.at ? 'Formu güncelle' : 'Formu doldur'}</button>
      {open && (
        <AnamnesisForm
          patientId=""
          initial={v.data ?? EMPTY_ANAMNESIS}
          hint="Lütfen her soruyu doğru ve eksiksiz yanıtlayın. Kayıt hekiminize iletilir."
          save={(d) => api.portalSaveAnamnesis(d)}
          onClose={() => setOpen(false)}
          onSaved={(x) => { setV(x); setOpen(false); onSaved(); }}
        />
      )}
    </>
  );
}

function Consents({ minor, name, onSigned }: { minor: boolean; name: string; onSigned(): void }) {
  const [c, setC] = useState<PortalConsents | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [signer, setSigner] = useState(minor ? '' : name);
  const [relation, setRelation] = useState<'HASTA' | 'VELI' | 'VASI'>(minor ? 'VELI' : 'HASTA');
  const [signed, setSigned] = useState(false);
  const [read, setRead] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pad = useRef<PadHandle>(null);
  useEffect(() => { api.portalConsents().then(setC, () => undefined); }, []);
  useEffect(() => { setRead(false); setSigned(false); setError(null); }, [open]);

  async function sign(templateId: string) {
    setBusy(true); setError(null);
    try {
      setC(await api.portalSignConsent({ templateId, planItemIds: [], signerName: signer, signerRelation: relation, signature: pad.current!.dataUrl() }));
      setOpen(null); onSigned();
    } catch (e) { setError(errText(e)); }
    setBusy(false);
  }
  if (!c) return <p className="muted">Yükleniyor…</p>;
  return (
    <>
      <h2>İmzanızı bekleyenler</h2>
      {!c.pending.length && <p className="muted">İmza bekleyen onam yok.</p>}
      {c.pending.map((t) => (
        <article key={t.templateId} className="portal-plan">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div><strong>{t.title}</strong>{t.items.length > 0 && <small className="muted block">{t.items.map((i) => `${i.tooth ? `${i.tooth} · ` : ''}${i.name}`).join(', ')}</small>}</div>
            {open !== t.templateId && <button className="btn small" onClick={() => setOpen(t.templateId)}>Oku ve imzala</button>}
          </div>
          {open === t.templateId && (
            <div className="portal-form">
              <div className="consent-body paper">{t.body}</div>
              <label className="check"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} /> Metni okudum, anladım ve onaylıyorum.</label>
              {minor && <p className="muted">18 yaşından küçük hastalarda onamı veli ya da vasi imzalar.</p>}
              <div className="grid-2">
                <label>İmzalayan<input value={signer} onChange={(e) => setSigner(e.target.value)} required /></label>
                <label>Yakınlık<Select value={relation} onChange={(e) => setRelation(e.target.value as typeof relation)}>{!minor && <option value="HASTA">Hastanın kendisi</option>}<option value="VELI">Veli</option><option value="VASI">Vasi</option></Select></label>
              </div>
              <SignaturePad ref={pad} label="Parmağınızla imzalayın" onChange={setSigned} />
              {error && <div className="alert" role="alert">{error}</div>}
              <div className="row">
                <button className="btn" onClick={() => setOpen(null)}>Vazgeç</button>
                <button className="btn primary" disabled={busy || !read || !signed || signer.trim().length < 3} onClick={() => sign(t.templateId)}>İmzala</button>
              </div>
            </div>
          )}
        </article>
      ))}
      {c.signed.length > 0 && (
        <>
          <h2>İmzaladıklarım</h2>
          <ul className="portal-items">{c.signed.map((s) => <li key={s.id}><div>{s.title}<small className="muted block">{day(s.signedAt)}</small></div></li>)}</ul>
        </>
      )}
    </>
  );
}

function Aftercare() {
  const [list, setList] = useState<PortalAftercare[] | null>(null);
  useEffect(() => { api.portalAftercare().then(setList, () => setList([])); }, []);
  if (!list) return <p className="muted">Yükleniyor…</p>;
  if (!list.length) return <p className="muted">Son 6 ayda size iletilmiş tedavi sonrası bilgilendirme yok.</p>;
  return (
    <ul className="portal-items">
      {list.map((a, i) => (
        <li key={i} className="portal-after">
          <div><strong>{a.title.replace(/ onamı$/i, '')}</strong><small className="muted block">{day(a.date)}{a.teeth.length ? ` · diş ${a.teeth.join(', ')}` : ''}</small><p>{a.text}</p></div>
        </li>
      ))}
    </ul>
  );
}

