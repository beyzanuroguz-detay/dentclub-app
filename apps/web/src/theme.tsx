import { Moon, Sun } from 'lucide-react';
import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { LOGIN_LOGO } from './config';

const FineTooth = lazy(() => import('./components/FineTooth'));

export type Theme = 'dark' | 'light';
/** v2: ferah tasarımla varsayılan aydınlık oldu; eski koyu seçim taşınmaz. */
const KEY = 'dentclub.theme.v2';

function read(): Theme {
  try {
    return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** Aydınlık tema varsayılan; seçim tarayıcıda hatırlanır. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(read);
  // Layout effect: data-theme, alt bileşenlerin effect'leri (ör. FineTooth renkleri) okumadan önce güncellenir.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1A1919' : '#F5F4F3');
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* depolama kapalıysa yalnız bu oturumda geçerli */
    }
  }, [theme]);
  return [theme, setTheme];
}

export function ThemeToggle({ theme, onChange }: { theme: Theme; onChange(t: Theme): void }) {
  return (
    <div className="seg theme-toggle" role="group" aria-label="Tema">
      <button type="button" aria-pressed={theme === 'dark'} aria-label="Koyu tema" title="Koyu tema" onClick={() => onChange('dark')}>
        <Moon size={16} strokeWidth={1.25} />
      </button>
      <button type="button" aria-pressed={theme === 'light'} aria-label="Aydınlık tema" title="Aydınlık tema" onClick={() => onChange('light')}>
        <Sun size={16} strokeWidth={1.25} />
      </button>
    </div>
  );
}

/** Arka plan ışık lekeleri ve doku. */
export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}

/** public/icon.svg logo dosyasıdır; yüklenemezse yuvarlak "DC" gösterilir. */
function Mark({ size }: { size: number }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span className="mark" style={{ width: size, height: size }} aria-hidden="true">DC</span>
  ) : (
    <img className="mark" src={`${import.meta.env.BASE_URL}icon.svg`} width={size} height={size} alt="" onError={() => setFailed(true)} />
  );
}

/** Giriş ekranındaki büyük amblem. */
export function Logo({ size = 120, theme = 'light' }: { size?: number; theme?: Theme }) {
  return (
    <div className="logo" role="img" aria-label="Dentclub">
      {LOGIN_LOGO === 'tooth' ? (
        <Suspense fallback={<span className="tooth-mark" />}>
          <FineTooth className="tooth-mark" dark={theme === 'dark'} />
        </Suspense>
      ) : (
        <Mark size={size} />
      )}
      <span className="brand-name" aria-hidden="true">DENTCLUB</span>
    </div>
  );
}

/** Menüdeki amblem: 42px yuvarlak logo ve DENTCLUB yazısı. */
export function Brand() {
  return (
    <div className="brand" role="img" aria-label="Dentclub">
      <Mark size={42} />
      <span className="brand-name" aria-hidden="true">DENTCLUB</span>
    </div>
  );
}
