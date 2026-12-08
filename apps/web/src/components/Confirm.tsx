import { type ReactNode, useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Portal } from './Portal';

interface Props {
  title: string;
  children: ReactNode;
  warnings?: string[];
  error?: string | null;
  confirmLabel: string;
  disabled?: boolean;
  onConfirm(): void;
  onClose(): void;
}

/** Onay penceresi. Başka bir pencerenin üstünde açılabilir; Esc yalnız bunu kapatır. */
export function Confirm({ title, children, warnings = [], error, confirmLabel, disabled, onConfirm, onClose }: Props) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    cancel.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <Portal>
      <div className="dialog-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="dialog confirm" role="alertdialog" aria-modal="true" aria-labelledby="cf-title" aria-describedby="cf-body">
          <h2 id="cf-title">{title}</h2>
          <div id="cf-body" className="confirm-body">{children}</div>
          {warnings.map((w) => (
            <div key={w} className="alert"><AlertTriangle size={16} strokeWidth={1.25} aria-hidden="true" />{w}</div>
          ))}
          {error && <div className="alert" role="alert">{error}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button ref={cancel} type="button" className="btn" onClick={onClose}>Vazgeç</button>
            <button type="button" className="btn primary" disabled={disabled} onClick={onConfirm}>{confirmLabel}</button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
