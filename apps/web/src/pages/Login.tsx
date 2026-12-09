import { type FormEvent, useState } from 'react';
import { IS_DEMO } from '../api';
import { DEMO_USERS } from '../api/demo';
import { useSession } from '../session';
import { Logo, type Theme, ThemeToggle } from '../theme';
import './login.css';

export function Login({ theme, onTheme }: { theme: Theme; onTheme(t: Theme): void }) {
  const { login } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent, as?: string) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(as ?? email, as ? 'demo' : password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-top"><ThemeToggle theme={theme} onChange={onTheme} /></div>
      <section className="login-brand">
        <Logo size={160} theme={theme} />
        <p>Randevudan tedavi kapanışına, kliniğin tüm günü tek ekranda.</p>
      </section>

      <section className="login-panel glass">
        <form onSubmit={(e) => submit(e)}>
          <h1>Giriş yap</h1>
          <p className="muted">Klinik hesabınızla devam edin.</p>
          {error && <div className="alert" role="alert">{error}</div>}
          <div className="field">
            <label htmlFor="email">E-posta</label>
            <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="password">Şifre</label>
            <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <button className="btn primary" disabled={busy}>{busy ? 'Giriş yapılıyor…' : 'Giriş yap'}</button>
        </form>

        {IS_DEMO && (
          <div className="demo-users">
            <p><strong>Önizleme:</strong> şifre gerekmez, bir rol seçin. Veriler örnektir.</p>
            {DEMO_USERS.map((u) => (
              <button key={u.email} className="btn" disabled={busy} onClick={(e) => submit(e, u.email)}>
                <span>{u.label}</span><small>{u.fullName}</small>
              </button>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
