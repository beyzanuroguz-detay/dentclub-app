import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

export type Theme = 'dark' | 'light';
const KEY = 'dentclub.theme';

function read(): Theme {
  try {
    return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

/** Koyu tema varsayılan; seçim tarayıcıda hatırlanır. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(read);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#221D23' : '#FAF5F0');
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
        <Moon size={16} strokeWidth={1.5} />
      </button>
      <button type="button" aria-pressed={theme === 'light'} aria-label="Aydınlık tema" title="Aydınlık tema" onClick={() => onChange('light')}>
        <Sun size={16} strokeWidth={1.5} />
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

/** Dentclub amblemi: DC ve DENTCLUB. */
export function Logo({ size = 112 }: { size?: number }) {
  return (
    <div className="logo" role="img" aria-label="Dentclub" style={{ width: size, height: size, fontSize: (16 * size) / 112 }}>
      <span>DC</span>
      <span>DENTCLUB</span>
    </div>
  );
}
