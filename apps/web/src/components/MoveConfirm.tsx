import { RESCHEDULE_DELAY_MIN, type AppointmentView, type MetaView } from '@dentclub/shared';
import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { at, clinicDate, fromMin, longDay, minutesOfDay, weekday } from '../format';
import { inShift } from '../pages/calendarLayout';
import { dative, dativeTime, durationOf, findConflict } from '../pages/moveRules';
import { notifyChanged } from '../patientRoute';
import { Confirm } from './Confirm';

export interface Target {
  date: string;
  time: string;
  doctorId: string;
  durationMin: number;
}

const WEEKDAY = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const isOffShiftError = (e: unknown) => e instanceof ApiError && e.fields.some((f) => f.field === 'offShift');

interface Props {
  appointment: AppointmentView;
  target: Target;
  doctors: MetaView['doctors'];
  onClose(): void;
  onMoved?(a: AppointmentView): void;
}

/** Taşıma ve süre değişikliği onayı. Çakışma varsa onaylanamaz; mesai dışıysa uyarır. */
export function MoveConfirm({ appointment: a, target, doctors, onClose, onMoved }: Props) {
  const [list, setList] = useState<AppointmentView[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverOff, setServerOff] = useState(false);

  useEffect(() => {
    api.listDay(target.date).then(setList, (e) => setError((e as Error).message));
  }, [target.date]);

  const doctor = doctors.find((d) => d.id === target.doctorId);
  const startsAt = at(target.date, target.time);
  const conflict = list && findConflict(list, { id: a.id, doctorId: target.doctorId, unitId: a.unit?.id ?? null, startsAt, durationMin: target.durationMin });
  const offShift = serverOff || (!!doctor && !inShift(doctor.shifts, target.date, target.time, target.durationMin));

  const oldDate = clinicDate(new Date(a.startsAt));
  const oldTime = fromMin(minutesOfDay(a.startsAt));
  const dayChanged = oldDate !== target.date;
  const doctorChanged = a.doctor.id !== target.doctorId;
  const onlyDuration = !dayChanged && !doctorChanged && oldTime === target.time;
  const end = (time: string, min: number) => {
    const [h, m] = time.split(':').map(Number);
    return fromMin(h * 60 + m + min);
  };

  const question = onlyDuration
    ? `Randevu süresi ${target.durationMin} dakika olsun mu?`
    : `Randevu ${dayChanged ? `${WEEKDAY[weekday(target.date) - 1]} ` : ''}${dativeTime(target.time)}${doctorChanged && doctor ? `, ${dative(doctor.name)}` : ''} taşınsın mı?`;

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const moved = await api.moveAppointment(a.id, { startsAt, doctorId: target.doctorId, durationMin: target.durationMin, offShiftConfirmed: offShift });
      notifyChanged();
      onMoved?.(moved);
      onClose();
    } catch (e) {
      // Vardiya bilgisi eskimişse sunucu uyarır; ikinci onayla kabul edilir.
      if (isOffShiftError(e)) setServerOff(true);
      else setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Confirm
      title={question}
      warnings={[...(conflict ? [conflict] : []), ...(offShift && doctor ? [`Bu saat ${doctor.name} için mesai dışı.`] : [])]}
      error={error}
      confirmLabel={busy ? 'Kaydediliyor…' : offShift ? (onlyDuration ? 'Mesai dışı kaydet' : 'Mesai dışı taşı') : onlyDuration ? 'Süreyi değiştir' : 'Taşı'}
      disabled={busy || !list || !!conflict}
      onConfirm={confirm}
      onClose={onClose}
    >
      <p>{a.patient.name}</p>
      <dl>
        <div><dt>Şimdi</dt><dd>{longDay(oldDate)}, {oldTime}–{end(oldTime, durationOf(a))} · {a.doctor.name}</dd></div>
        <div><dt>Yeni</dt><dd>{longDay(target.date)}, {target.time}–{end(target.time, target.durationMin)} · {doctor?.name}</dd></div>
      </dl>
      {(dayChanged || oldTime !== target.time) && <p className="muted">Durum “Planlandı” olur. Hastaya hatırlatma gittiyse yeni saat ve onay bağlantısı {RESCHEDULE_DELAY_MIN} dakika sonra gönderilir.</p>}
    </Confirm>
  );
}
