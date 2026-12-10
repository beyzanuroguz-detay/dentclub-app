import { type RefObject, useEffect } from 'react';

/** Açılır kutu: dışarı tıklayınca ya da Esc ile kapanır. */
export function useDismiss(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && close();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    addEventListener('pointerdown', down, true);
    addEventListener('keydown', key);
    return () => {
      removeEventListener('pointerdown', down, true);
      removeEventListener('keydown', key);
    };
  }, [open, ref, close]);
}
