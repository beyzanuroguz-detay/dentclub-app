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
    if (dark) handle.current?.setColors('#f5e6d8', '#b88f9f');
    else handle.current?.setColors('#b88f9f', '#5e3f68');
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
