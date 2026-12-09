import { useEffect, useRef } from 'react';
import { mountFineTooth } from './fineTooth';

export default function FineTooth({ dark = false, className }: { dark?: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<ReturnType<typeof mountFineTooth> | null>(null);

  useEffect(() => {
    handle.current = mountFineTooth(canvas.current!);
    return () => handle.current?.dispose();
  }, []);

  useEffect(() => {
    if (dark) {
      // Koyu tema vurgu tonları (styles.css --g1 açık / --g2 koyu; buton ve sayaç degradesi)
      const css = getComputedStyle(document.documentElement);
      handle.current?.setColors(css.getPropertyValue('--g1').trim(), css.getPropertyValue('--g2').trim());
    } else handle.current?.setColors('#b88f9f', '#5e3f68');
  }, [dark]);

  return (
    <canvas
      ref={canvas}
      className={className}
      style={{ display: 'block', margin: '0 auto' }}
      aria-hidden="true"
    />
  );
}
