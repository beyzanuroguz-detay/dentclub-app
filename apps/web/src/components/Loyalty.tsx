import { formatKurus, LOYALTY_TIERS, OFFER_STATUSES, parseTlToKurus, type LoyaltyOfferInput, type LoyaltyView, type OfferSuggestion } from '@dentclub/shared';
import { Gift, Plus } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { addDays, clinicDate } from '../format';
import { useSession } from '../session';
import { Sheet } from './Payments';
import { DateInput } from './ui';

const dt = (s: string) => new Date(s.length === 10 ? `${s}T12:00:00+03:00` : s).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' });
const tierLabel = (id: string) => LOYALTY_TIERS.find((t) => t.id === id)?.label ?? id;
const errText = (e: unknown) => (e instanceof ApiError && e.fields.length ? e.fields.map((f) => f.message).join(' · ') : (e as Error).message);
const offerText = (o: { discountPct: number | null; discountKurus: number | null; points: number | null }) =>
  [o.discountPct ? `%${o.discountPct}` : null, o.discountKurus ? formatKurus(o.discountKurus) : null, o.points ? `${o.points} puan` : null].filter(Boolean).join(' · ');

/** Hasta kartı > Sadakat: puan, seviye ve kişiye özel teklifler. */
export function LoyaltyTab({ patientId, onToast }: { patientId: string; onToast(t: string): void }) {
  const { can } = useSession();
  const [v, setV] = useState<LoyaltyView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [offering, setOffering] = useState<OfferSuggestion | null | undefined>(undefined);
  useEffect(() => { api.loyalty(patientId).then(setV, (e) => setError(e.message)); }, [patientId]);
  const run = async (p: Promise<LoyaltyView>, msg: string) => {
    try { setV(await p); onToast(msg); setError(null); } catch (e) { setError(errText(e)); }
  };

  if (!v) return <div className="glass card">{error ? <div className="alert" role="alert">{error}</div> : <p className="muted">Yükleniyor…</p>}</div>;
  const w = can('odeme:yaz');
  return (
    <div className="glass card pay">
      <div className="card-head">
        <div><h2>Sadakat programı</h2><span className="muted">Her 100 TL net tahsilat 1 puan; 1 puan 1 TL indirim. Seviye toplam kazanılan puana göre.</span></div>
        {w && <div className="row"><button className="btn small" onClick={() => setMoving(true)}>Puan ekle / düş</button><button className="btn primary small" onClick={() => setOffering(null)}><Plus size={14} strokeWidth={1.5} />Teklif ver</button></div>}
      </div>
      {error && <div className="alert" role="alert">{error}</div>}
      <div className="pay-sum">
        <div className="pay-stat"><small className="muted">Puan bakiyesi</small><b>{v.balance}</b></div>
        <div className="pay-stat"><small className="muted">Seviye</small><b>{tierLabel(v.tier)}</b>{v.next && <small className="muted">{tierLabel(v.next.tier)} için {v.next.remaining} puan</small>}</div>
        <div className="pay-stat"><small className="muted">Tahsilattan</small><b>{v.earnedFromPayments}</b></div>
        <div className="pay-stat"><small className="muted">Elle / harcanan</small><b>{v.manual > 0 ? `+${v.manual}` : v.manual}</b></div>
      </div>

      <h3>Kişiye özel öneriler</h3>
      {v.suggestions.length === 0 && <p className="muted">Şu an öneri yok.</p>}
      <ul className="tpl-list">
        {v.suggestions.map((s) => (
          <li key={s.title}>
            <div><Gift size={14} strokeWidth={1.5} /> {s.title} <small className="muted block">{s.reason}</small></div>
            {w && <button className="btn small" onClick={() => setOffering(s)}>Teklif olarak kaydet</button>}
          </li>
        ))}
      </ul>

      <h3>Teklifler</h3>
      {v.offers.length === 0 && <p className="muted">Teklif yok.</p>}
      <ul className="tpl-list">
        {v.offers.map((o) => (
          <li key={o.id}>
            <div>
              {o.title} <span className="badge">{o.expired ? 'Süresi doldu' : OFFER_STATUSES[o.status]}</span>
              <small className="muted block">{offerText(o)}{offerText(o) ? ' · ' : ''}son gün {dt(o.validUntil)} · {o.by}{o.note ? ` · ${o.note}` : ''}</small>
            </div>
            {w && o.status === 'ACIK' && (
              <div className="row">
                {!o.expired && <button className="btn small" onClick={() => run(api.closeLoyaltyOffer(o.id, 'KULLANILDI'), 'Teklif kullanıldı.')}>Kullanıldı</button>}
                <button className="btn small danger" onClick={() => run(api.closeLoyaltyOffer(o.id, 'IPTAL'), 'Teklif iptal edildi.')}>İptal</button>
              </div>
            )}
          </li>
        ))}
      </ul>

      <h3>Puan hareketleri</h3>
      {v.moves.length === 0 && <p className="muted">Elle hareket yok.</p>}
      <ul className="tpl-list">
        {v.moves.map((m) => <li key={m.id}><div><strong>{m.points > 0 ? `+${m.points}` : m.points}</strong> {m.reason} <small className="muted block">{dt(m.at)} · {m.by}</small></div></li>)}
      </ul>

      {moving && <MoveDialog onClose={() => setMoving(false)} onSave={async (points, reason) => { const r = await api.addLoyaltyMove(patientId, { points, reason }); setV(r); setMoving(false); onToast('Puan kaydedildi.'); }} />}
      {offering !== undefined && <OfferDialog seed={offering} onClose={() => setOffering(undefined)} onSave={async (input) => { const r = await api.addLoyaltyOffer(patientId, input); setV(r); setOffering(undefined); onToast('Teklif kaydedildi.'); }} />}
    </div>
  );
}

function MoveDialog({ onClose, onSave }: { onClose(): void; onSave(points: number, reason: string): Promise<void> }) {
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try { await onSave(Number(points), reason); } catch (x) { setError(errText(x)); }
  };
  return (
    <Sheet title="Puan ekle / düş" onClose={onClose} onSubmit={submit} error={error}>
      <div className="field"><label htmlFor="ly-p">Puan (düşmek için eksi)</label><input id="ly-p" inputMode="numeric" value={points} onChange={(e) => setPoints(e.target.value)} placeholder="ör. 50 ya da -100" /></div>
      <div className="field"><label htmlFor="ly-r">Açıklama</label><input id="ly-r" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="ör. Tavsiye bonusu" /></div>
      <footer><button type="button" className="btn" onClick={onClose}>Vazgeç</button><button className="btn primary">Kaydet</button></footer>
    </Sheet>
  );
}

function OfferDialog({ seed, onClose, onSave }: { seed: OfferSuggestion | null; onClose(): void; onSave(i: LoyaltyOfferInput): Promise<void> }) {
  const [title, setTitle] = useState(seed?.title ?? '');
  const [pct, setPct] = useState(seed?.discountPct ? String(seed.discountPct) : '');
  const [tl, setTl] = useState(seed?.discountKurus ? String(seed.discountKurus / 100) : '');
  const [until, setUntil] = useState(addDays(clinicDate(), 30));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await onSave({ title, discountPct: pct ? Number(pct) : null, discountKurus: tl ? parseTlToKurus(tl) : null, points: seed?.points ?? null, validUntil: until, note: note || null });
    } catch (x) { setError(errText(x)); }
  };
  return (
    <Sheet title="Kişiye özel teklif" onClose={onClose} onSubmit={submit} error={error}>
      <div className="field"><label htmlFor="of-t">Teklif</label><input id="of-t" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div className="row">
        <div className="field"><label htmlFor="of-p">İndirim %</label><input id="of-p" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value)} /></div>
        <div className="field"><label htmlFor="of-k">ya da tutar (TL)</label><input id="of-k" inputMode="decimal" value={tl} disabled={!!seed?.points} onChange={(e) => setTl(e.target.value)} /></div>
      </div>
      {seed?.points ? <p className="muted">Kullanıldığında {seed.points} puan düşülür.</p> : null}
      <div className="field"><label htmlFor="of-u">Son geçerlilik</label><DateInput id="of-u" value={until} onChange={(e) => setUntil(e.target.value)} /></div>
      <div className="field"><label htmlFor="of-n">Not</label><input id="of-n" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <footer><button type="button" className="btn" onClick={onClose}>Vazgeç</button><button className="btn primary">Kaydet</button></footer>
    </Sheet>
  );
}
