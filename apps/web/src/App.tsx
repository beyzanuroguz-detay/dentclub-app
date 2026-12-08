import { PlansPage } from './pages/PlansPage';
import type { MetaView, PatientSummary } from '@dentclub/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { KvkkDialog } from './components/KvkkDialog';
import { NewAppointmentDialog } from './components/NewAppointmentDialog';
import { PatientForm } from './components/PatientForm';
import { Shell, Soon } from './components/Shell';
import { clinicDate } from './format';
import { Calendar } from './pages/Calendar';
import { Dashboard } from './pages/Dashboard';
import { LabPage } from './pages/Lab';
import { PaymentsPage } from './components/Payments';
import { PublicReminder, RecallPage } from './pages/Recall';
import { ReportsPage } from './pages/ReportsPage';
import { Login } from './pages/Login';
import { PatientCard } from './pages/PatientCard';
import { Settings } from './pages/Settings';
import { Patients } from './pages/Patients';
import { useRoute, useSession } from './session';
import { Backdrop, useTheme } from './theme';

interface Draft { date: string; doctorId?: string; time?: string; patient?: PatientSummary }

export function App() {
  const { user, ready, can } = useSession();
  const [theme, setTheme] = useTheme();
  const [route] = useRoute('pano');
  const [meta, setMeta] = useState<MetaView | null>(null);
  const [date, setDate] = useState(clinicDate);
  const [version, setVersion] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [newPatient, setNewPatient] = useState(false);
  const [askConsent, setAskConsent] = useState<import('@dentclub/shared').PatientDetail | null>(null);
  const [section, sub, part] = route.split('/');

  const loadMeta = useCallback(() => api.meta().then(setMeta, () => setMeta(null)), []);
  useEffect(() => {
    if (user) loadMeta();
  }, [user, loadMeta]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  /** Hekimin paletteki tonu: hekim listesindeki sırası (krem, şampanya, bronz). */
  const toneOf = useCallback(
    (id: string) => {
      const i = meta?.doctors.findIndex((d) => d.id === id) ?? -1;
      return i < 0 ? null : i % 3;
    },
    [meta],
  );

  if (section === 'r' && sub) return (<><Backdrop /><PublicReminder token={sub} /></>);
  if (!ready) return <Backdrop />;
  if (!user) return (<><Backdrop /><Login theme={theme} onTheme={setTheme} /></>);

  return (
    <>
      <Backdrop />
      <Shell route={route} theme={theme} onTheme={setTheme} toneOf={toneOf}>
        {route === 'pano' && <Dashboard key={version} meta={meta} toneOf={toneOf} onNew={() => setDraft({ date: clinicDate() })} />}
        {route === 'takvim' && (
          <Calendar
            date={date}
            onDate={setDate}
            meta={meta}
            toneOf={toneOf}
            version={version}
            onSlot={(doctorId, time) => setDraft({ date, doctorId, time })}
            onNew={() => setDraft({ date })}
          />
        )}
        {section === 'hastalar' && !sub && <Patients version={version} onNew={() => setNewPatient(true)} />}
        {section === 'hastalar' && sub && (
          <PatientCard
            id={sub}
            initialTab={part}
            version={version}
            toneOf={toneOf}
            onToast={setToast}
            onAppointment={(patient) => setDraft({ date: clinicDate(), patient })}
          />
        )}
        {section === 'planlar' && can('plan:oku') && <PlansPage />}
        {section === 'lab' && can('lab:yaz') && <LabPage meta={meta} onAppointment={(patient, d) => setDraft({ date: d, patient })} />}
        {section === 'odemeler' && can('odeme:oku') && <PaymentsPage />}
        {section === 'hatirlatma' && can('hasta:oku') && <RecallPage />}
        {section === 'raporlar' && can('rapor:oku') && <ReportsPage />}
        {section === 'ayarlar' && can('ayar:yonet') && <Settings toneOf={toneOf} onChanged={loadMeta} />}
        {!['pano', 'takvim', 'hastalar', 'planlar', 'lab', 'odemeler', 'hatirlatma', 'raporlar', 'ayarlar'].includes(section) && <Soon item={section} />}

        {newPatient && (
          <PatientForm
            onClose={() => setNewPatient(false)}
            onSaved={(p) => {
              setNewPatient(false);
              location.hash = `hastalar/${p.id}`;
              setToast(`${p.firstName} ${p.lastName} kaydedildi.`);
              if (!p.kvkk) setAskConsent(p);
            }}
          />
        )}
        {askConsent && (
          <KvkkDialog
            patient={askConsent}
            onClose={() => setAskConsent(null)}
            onSaved={() => {
              setAskConsent(null);
              setVersion((v) => v + 1);
              setToast('KVKK onayı kaydedildi.');
            }}
          />
        )}

        {draft && meta && (
          <NewAppointmentDialog
            meta={meta}
            initial={draft}
            onClose={() => setDraft(null)}
            onCreated={(a) => {
              setDraft(null);
              setVersion((v) => v + 1);
              setToast(`${a.patient.name} için randevu kaydedildi.`);
              if (section === 'takvim') setDate(clinicDate(new Date(a.startsAt)));
            }}
          />
        )}
        {toast && <div className="toast" role="status">{toast}</div>}
      </Shell>
    </>
  );
}
