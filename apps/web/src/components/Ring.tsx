/** Dairesel ilerleme halkası; renk varsayılan şampanya vurgu, hekim halkalarında hekim tonu. */
export function Ring({ value, size = 96, label, tone, stroke = 7 }: { value: number; size?: number; label: string; tone?: number | null; stroke?: number }) {
  const r = 40 - stroke / 2 - 1;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={`ring ${tone !== undefined && tone !== null ? `doc-${tone}` : ''}`} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg viewBox="0 0 80 80" aria-hidden="true">
        <circle cx="40" cy="40" r={r} fill="none" className="ring-track" strokeWidth={stroke} />
        <circle cx="40" cy="40" r={r} fill="none" className="ring-value" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(c * v) / 100} ${c}`} transform="rotate(-90 40 40)" />
      </svg>
      <span style={{ fontSize: size * 0.27 }}>%{Math.round(v)}</span>
    </div>
  );
}
