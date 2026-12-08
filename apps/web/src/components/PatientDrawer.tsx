import type { PatientSummary } from '@dentclub/shared';
import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { PatientCard } from '../pages/PatientCard';
import { closePatient, notifyChanged, type PatientTarget } from '../patientRoute';
import { Portal } from './Portal';
import './drawer.css';

interface Props {
  target: PatientTarget;
  version: number;
  toneOf(id: string): number | null;
  onToast(msg: string): void;
  onAppointment(p: PatientSummary): void;
}

/** Hasta detayı: sağdan açılan geniş çekmece. Esc, dışına tıklama ve geri tuşu kapatır. */
export function PatientDrawer({ target, version, ...rest }: Props) {
  const back = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    // Üstte başka pencere ya da açılır kutu varsa Esc onundur.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const layers = document.querySelectorAll('.dialog-back, .viewer');
      if (layers[layers.length - 1] !== back.current || document.querySelector('.alert-pop')) return;
      closePatient();
    };
    addEventListener('keydown', onKey, true);
    document.body.style.overflow = 'hidden';
    return () => {
      removeEventListener('keydown', onKey, true);
      document.body.style.overflow = '';
      before?.focus();
      notifyChanged();
    };
  }, []);

  return (
    <Portal>
      <div ref={back} className="dialog-back sheet drawer-back" onMouseDown={(e) => e.target === e.currentTarget && closePatient()}>
        <aside ref={panel} tabIndex={-1} className="drawer-panel" role="dialog" aria-modal="true" aria-label="Hasta detayı">
          <button type="button" className="icon-btn small drawer-close" onClick={closePatient} aria-label="Kapat"><X size={16} strokeWidth={1.25} /></button>
          <PatientCard key={target.id} id={target.id} tab={target.tab} appointment={target.appointment} version={version} {...rest} />
        </aside>
      </div>
    </Portal>
  );
}
