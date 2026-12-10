import { PatientName } from '../components/PatientName';
import {
  REQUEST_PARTS,
  REQUEST_STATUS_LABELS,
  type AppointmentRequestView,
  OUTBOUND_STATUS, RECALL_KINDS, RECALL_RULES, MESSAGE_EVENTS,
  type OutboundKind, type PublicReminderView, type RecallKind, type RecallOverview, type ReminderReply,
} from '@dentclub/shared';
import { CalendarCheck, CalendarClock, Link2, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDataVersion } from '../patientRoute';
import { api } from '../api';
import { useSession } from '../session';
import './recall.css';

const dt = (iso: string) => new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const day = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('tr-TR') : '—');
const kindLabel = (k: OutboundKind) => MESSAGE_EVENTS[k];
const REPLY: Record<ReminderReply, string> = { ONAY: 'Onayladı', ERTELE: 'Ertelemek istedi' };
const HINT: Record<RecallKind, string> = {
  KONTROL_HATIRLATMA: `Son gelişi ${RECALL_RULES.kontrolAy}–${RECALL_RULES.uzunSureAy} ay önce, randevusu yok. İzinli hastalara saat ${RECALL_RULES.gonderimSaati}:00'dan sonra kendiliğinden bir kez gider.`,
  YARIM_TEDAVI: `Onaylı planında yapılmamış kalem var, ${RECALL_RULES.yarimGun} gündür gelmiyor, randevusu yok. Arayın ya da mesaj gönderin.`,
  UZUN_SURE: `${RECALL_RULES.uzunSureAy} aydan uzun süredir gelmiyor, randevusu yok.`,
  DOGUM_GUNU: 'Bugün doğum günü. Mesajda oran/indirim yok: hediye ve klinik ziyaretine davet. İzinli hastalara kendiliğinden gider.',
};

/** T-01…T-03 Hatırlatmalar: randevu hatırlatmaları, geri çağırma listeleri, gönderim geçmişi. */
export function RecallPage() {
  const { can } = useSession();
  const [o, setO] = useState<RecallOverview | null>(null);
  const [tab, setTab] = useState<RecallKind | 'RANDEVU' | 'GECMIS' | 'TALEP'>('RANDEVU');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = () => api.recall().then(setO, (e) => setMsg({ ok: false, text: e.message }));
  const changed = useDataVersion();
  useEffect(() => { load(); }, [changed]);
  useEffect(() => setSel(new Set()), [tab]);

  async function send(kind: RecallKind) {
    setBusy(true);
    try {
      const r = await api.sendRecall(kind, [...sel]);
      const skipped = r.skipped.map((s) => `${s.name}: ${s.reason}`).join('; ');
      setMsg({ ok: r.skipped.length === 0, text: `${r.sent} mesaj gönderildi.${skipped ? ` Gönderilmeyen: ${skipped}` : ''}` });
      setSel(new Set());
      await load();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  const tabs: [typeof tab, string, number | null][] = [
    ['RANDEVU', 'Randevu hatırlatma', o?.upcoming.length ?? null],
    ...(Object.keys(RECALL_KINDS) as RecallKind[]).map((k): [RecallKind, string, number | null] => [k, RECALL_KINDS[k], o?.lists[k].length ?? null]),
    ['TALEP', 'Online talepler', null],
    ['GECMIS', 'Gönderilenler', null],
  ];

  return (
    <div className="page recall-page">
      <div className="page-head"><h1>Hatırlatmalar</h1></div>
      <div className="tabs" role="tablist">
        {tabs.map(([k, label, n]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}{n !== null && <small className="muted"> {n}</small>}</button>)}
      </div>
      {msg && <div className={`alert ${msg.ok ? 'ok' : ''}`} role="status">{msg.text}</div>}
      {tab === 'TALEP' ? <OnlineRequests canWrite={can('randevu:yaz')} /> : !o ? <p className="muted">Yükleniyor…</p> : tab === 'RANDEVU' ? (
        <div className="glass card">
          <p className="muted">Randevudan 24 saat önce (Ayarlar › Mesajlar'daki süre) onay/erteleme bağlantılı mesaj kendiliğinden gider. Erteleyen hastanın randevusu boşalır, hekime ve asistana bildirim düşer.</p>
          {o.upcoming.length === 0 && <p className="muted">Yaklaşan randevu yok.</p>}
          <ul className="tpl-list">
            {o.upcoming.map((u) => (
              <li key={u.appointmentId}>
                <div>
                  <PatientName id={u.patient.id} name={u.patient.name} /> <small className="muted">{dt(u.startsAt)} · {u.doctor}</small>
                  <small className="muted block">{u.messageStatus === 'BEKLIYOR' ? 'Yeni saat mesajı birazdan gönderilecek' : u.sentAt ? `${u.messageStatus ? OUTBOUND_STATUS[u.messageStatus] : ''} ${dt(u.sentAt)}` : 'Henüz gönderilmedi'}</small>
                </div>
                {u.reply === 'ONAY' && <span className="badge tiny ok"><CalendarCheck size={13} /> {REPLY.ONAY}</span>}
                {u.reply === 'ERTELE' && <span className="badge tiny warn"><CalendarClock size={13} /> {REPLY.ERTELE}</span>}
                {u.token && !u.reply && <a className="icon-btn small plain" href={`#r/${u.token}`} target="_blank" rel="noreferrer" title="Hastanın bağlantısını aç (telefonla yanıt verirse)" aria-label="Bağlantıyı aç"><Link2 size={14} strokeWidth={1.5} /></a>}
              </li>
            ))}
          </ul>
        </div>
      ) : tab === 'GECMIS' ? (
        <div className="glass card">
          {o.log.length === 0 && <p className="muted">Henüz mesaj yok.</p>}
          <ul className="tpl-list">
            {o.log.map((m) => (
              <li key={m.id}>
                <div>
                  <PatientName id={m.patient.id} name={m.patient.name} /> <small className="muted">{kindLabel(m.kind)} · {m.channel ?? '—'} · {dt(m.createdAt)}{m.by ? ` · ${m.by}` : ' · otomatik'}</small>
                  {m.body && <small className="muted block">{m.body}</small>}
                  {m.error && <small className="err block">{m.error}</small>}
                </div>
                <span className={`badge tiny ${m.status === 'GONDERILDI' ? 'ok' : 'warn'}`}>{m.reply ? REPLY[m.reply] : OUTBOUND_STATUS[m.status]}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="glass card">
          <div className="card-head">
            <p className="muted">{HINT[tab]}</p>
            {can('randevu:yaz') && <button className="btn primary small" disabled={!sel.size || busy} onClick={() => send(tab)}><Send size={14} /> Gönder ({sel.size})</button>}
          </div>
          {o.lists[tab].length === 0 && <p className="muted">Listede hasta yok.</p>}
          <ul className="tpl-list">
            {o.lists[tab].map((c) => (
              <li key={c.patient.id}>
                {can('randevu:yaz') && <input type="checkbox" aria-label={`${c.patient.name} seç`} checked={sel.has(c.patient.id)} onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(c.patient.id); else n.delete(c.patient.id); setSel(n); }} />}
                <div>
                  <PatientName id={c.patient.id} name={c.patient.name} /> <small className="muted"><a href={`tel:${c.patient.phone}`}>{c.patient.phone}</a> · son geliş {day(c.lastVisit)}</small>
                  <small className="muted block">{c.detail ? `${c.detail} · ` : ''}{c.lastSentAt ? `son mesaj ${day(c.lastSentAt)}` : 'mesaj gönderilmedi'}</small>
                </div>
                {tab !== 'YARIM_TEDAVI' && !c.iys && <span className="badge tiny warn" title="Ticari ileti izni yok: yalnız telefonla aranabilir">İYS izni yok</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** DENT-20 Online randevu talepleri (hasta portalı ve web sitesi). Asistan arayıp takvimden randevu verir, sonra talebi kapatır. */
function OnlineRequests({ canWrite }: { canWrite: boolean }) {
  const [list, setList] = useState<AppointmentRequestView[] | null>(null);
  const [all, setAll] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api.appointmentRequests(all ? undefined : 'BEKLIYOR').then(setList, (e) => setErr(e.message));
  useEffect(() => { load(); }, [all]); // eslint-disable-line react-hooks/exhaustive-deps
  async function close(id: string, status: 'RANDEVU' | 'RED') {
    try { await api.closeAppointmentRequest(id, status); await load(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <div className="glass card">
      <div className="row card-head">
        <p className="muted">Hastaların portaldan ve web sitesinden bıraktığı talepler. Hasta portalı: <a href="#hasta">#hasta</a>, web formu: <a href="#hasta/talep">#hasta/talep</a>.</p>
        <div className="seg" role="group" aria-label="Filtre">
          <button aria-pressed={!all} onClick={() => setAll(false)}>Bekleyen</button>
          <button aria-pressed={all} onClick={() => setAll(true)}>Tümü</button>
        </div>
      </div>
      {err && <div className="alert" role="alert">{err}</div>}
      {list && !list.length && <p className="muted">Talep yok.</p>}
      <ul className="tpl-list">
        {list?.map((r) => (
          <li key={r.id}>
            <div>
              {r.patientId ? <PatientName id={r.patientId} name={r.name} /> : <span>{r.name} <span className="badge tiny">Yeni hasta</span></span>}{' '}
              <small className="muted"><a href={`tel:${r.phone}`}>{r.phone}</a> · {day(r.preferredDate)} {REQUEST_PARTS[r.part]}{r.procedure ? ` · ${r.procedure}` : ''}</small>
              {r.note && <small className="muted block">{r.note}</small>}
            </div>
            {r.status === 'BEKLIYOR' && canWrite ? (
              <>
                <button className="btn small primary" onClick={() => close(r.id, 'RANDEVU')}>Randevu verildi</button>
                <button className="btn small" onClick={() => close(r.id, 'RED')}>Kapat</button>
              </>
            ) : <span className="badge tiny">{REQUEST_STATUS_LABELS[r.status]}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** T-04 Hastanın hatırlatma bağlantısı: oturum gerektirmez. */
export function PublicReminder({ token }: { token: string }) {
  const [v, setV] = useState<PublicReminderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.publicReminder(token).then(setV, (e) => setError(e.message)); }, [token]);
  async function answer(r: ReminderReply) {
    setBusy(true);
    try { setV(await api.answerReminder(token, r)); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return (
    <main className="reminder-public">
      <div className="glass card">
        {error && <div className="alert" role="alert">{error}</div>}
        {v && (
          <>
            <h1>{v.clinicName}</h1>
            <p>Merhaba {v.firstName},</p>
            <p><strong>{new Date(v.startsAt).toLocaleString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</strong> tarihinde randevunuz var.</p>
            {v.reply === 'ONAY' && <p className="ok-text">Teşekkürler, randevunuz onaylandı. Görüşmek üzere.</p>}
            {v.reply === 'ERTELE' && <p className="ok-text">Erteleme isteğiniz alındı. Yeni gün için sizi arayacağız.</p>}
            {!v.reply && v.closed && <p className="muted">Bu randevu için yanıt verilemiyor. Lütfen kliniği arayın.</p>}
            {!v.reply && !v.closed && (
              <div className="reminder-actions">
                <button className="btn primary" disabled={busy} onClick={() => answer('ONAY')}><CalendarCheck size={16} /> Geleceğim</button>
                <button className="btn" disabled={busy} onClick={() => answer('ERTELE')}><CalendarClock size={16} /> Ertelemek istiyorum</button>
              </div>
            )}
          </>
        )}
        {!v && !error && <p className="muted">Yükleniyor…</p>}
      </div>
    </main>
  );
}
