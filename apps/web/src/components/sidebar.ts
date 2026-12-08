import { useCallback, useEffect, useState } from 'react';

const KEY = 'dentclub.sidebar';
const isMac = /Mac|iPad|iPhone/.test(navigator.platform);

/** Kayıtlı seçim varsa o; yoksa tablet, mobil ve dokunmatik ekranda kapalı. */
export function initialOpen(stored: string | null, compact: boolean): boolean {
  return stored ? stored === 'open' : !compact;
}

function read(): boolean {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch {
    /* depolama kapalı */
  }
  return initialOpen(stored, matchMedia('(max-width: 1180px), (pointer: coarse)').matches);
}

/** Sol menünün açık/kapalı hâli; ⌘B (Windows'ta Ctrl+B) ile değişir, seçim hatırlanır. */
export function useSidebar() {
  const [open, setOpen] = useState(read);
  const toggle = useCallback(() => {
    setOpen((o) => {
      try {
        localStorage.setItem(KEY, o ? 'closed' : 'open');
      } catch {
        /* yalnız bu oturumda geçerli */
      }
      return !o;
    });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(isMac ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'b') return;
      e.preventDefault();
      toggle();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [toggle]);
  return { open, toggle, shortcut: isMac ? '⌘B' : 'Ctrl+B' };
}
