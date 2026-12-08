import { useId } from 'react';

/** Dairesel ilerleme halkası: degrade, yuvarlak uçlu. */
export function Ring({ value, size = 96, label, stroke = 7 }: { value: number; size?: number; label: string; stroke?: number }) {
  const id = useId();
  const r = 40 - stroke / 2 - 1;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="ring" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" style={{ stopColor: 'var(--g1)' }} />
            <stop offset="1" style={{ stopColor: 'var(--g2)' }} />
          </linearGradient>
        </defs>
        <circle cx="40" cy="40" r={r} fill="none" className="ring-track" strokeWidth={stroke} />
        {v > 0 && <circle cx="40" cy="40" r={r} fill="none" className="ring-value" stroke={`url(#${id})`} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(c * v) / 100} ${c}`} transform="rotate(-90 40 40)" />}
      </svg>
      <span style={{ fontSize: size * 0.24 }}>%{Math.round(v)}</span>
    </div>
  );
}
