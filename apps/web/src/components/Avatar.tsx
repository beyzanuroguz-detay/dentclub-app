/** Baş harfler: "Dt. Bersu Leylek" → BL, "Dt. Gece" → DG. */
export function initials(name: string): string {
  const parts = name.replace(/^Dt\.?\s+/i, '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return (name.startsWith('Dt') ? 'D' : '') + parts[0][0].toLocaleUpperCase('tr');
  return (parts[0][0] + parts[parts.length - 1][0]).toLocaleUpperCase('tr');
}

/** Hekim avatarı; tone = hekimin paletteki tonu (0 krem, 1 şampanya, 2 bronz). */
export function Avatar({ name, tone, size }: { name: string; tone: number | null; size?: 'sm' | 'lg' }) {
  return (
    <span className={`avatar ${size ?? ''} doc-${tone ?? 1}`} aria-hidden="true" title={name}>
      {initials(name)}
    </span>
  );
}
