import type { Permission, Role } from '@dentclub/shared';
import {
  BellRing,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
  Package,
  SlidersHorizontal,
  Users,
  Wallet,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { IS_DEMO } from '../api';
import { useSidebar } from './sidebar';
import { useSession } from '../session';
import { Brand, type Theme, ThemeToggle } from '../theme';
import { Avatar } from './Avatar';
import { NotificationBell } from './Notifications';
import './shell.css';

export const ROLE_LABELS: Record<Role, string> = {
  YONETICI: 'Yönetici hekim',
  HEKIM: 'Hekim',
  GECE_HEKIMI: 'Gece hekimi',
  ASISTAN: 'Asistan',
  HASTA: 'Hasta',
};

interface NavItem {
  route: string;
  label: string;
  short: string;
  icon: LucideIcon;
  perm: Permission;
  /** Henüz yapılmamış ekranlar: Jira görevi */
  soon?: string;
}

const NAV: NavItem[] = [
  { route: 'pano', label: 'Genel Bakış', short: 'Ana Sayfa', icon: LayoutDashboard, perm: 'randevu:oku' },
  { route: 'takvim', label: 'Takvim', short: 'Randevu', icon: CalendarDays, perm: 'randevu:oku' },
  { route: 'hastalar', label: 'Hastalar', short: 'Hastalar', icon: Users, perm: 'hasta:oku' },
  { route: 'planlar', label: 'Tedavi Planları', short: 'Planlar', icon: ClipboardList, perm: 'plan:oku' },
  { route: 'lab', label: 'Laboratuvar', short: 'Lab', icon: FlaskConical, perm: 'lab:yaz' },
  { route: 'odemeler', label: 'Ödemeler', short: 'Ödemeler', icon: Wallet, perm: 'odeme:oku' },
  { route: 'hatirlatma', label: 'Hatırlatmalar', short: 'Hatırlatma', icon: BellRing, perm: 'hasta:oku' },
  { route: 'stok', label: 'Stok', short: 'Stok', icon: Package, perm: 'stok:yaz', soon: 'DENT-18' },
  { route: 'raporlar', label: 'Raporlar', short: 'Raporlar', icon: ChartColumn, perm: 'rapor:oku', soon: 'DENT-19' },
  { route: 'ayarlar', label: 'Ayarlar', short: 'Ayarlar', icon: SlidersHorizontal, perm: 'ayar:yonet' },
];

/** Mobil alt menüde gösterilecek bölümler (en fazla 5). */
const MOBILE = ['pano', 'takvim', 'hastalar', 'planlar'];

interface Props {
  route: string;
  theme: Theme;
  onTheme(t: Theme): void;
  toneOf(userId: string): number | null;
  children: ReactNode;
}

export function Shell({ route: fullRoute, theme, onTheme, toneOf, children }: Props) {
  const route = fullRoute.split('/')[0];
  const { user, logout, can } = useSession();
  const { open, toggle, shortcut } = useSidebar();
  const [tip, setTip] = useState<{ text: string; top: number } | null>(null);
  useEffect(() => setTip(null), [open, fullRoute]);
  if (!user) return null;
  /** Kapalı menüde ad, ikonun yanında görünür (sabit konum: kaydırma alanı kırpmaz). */
  const tipFor = (text: string) => {
    if (open) return {};
    const show = (e: { currentTarget: HTMLElement }) => {
      const r = e.currentTarget.getBoundingClientRect();
      setTip({ text, top: r.top + r.height / 2 });
    };
    const hide = () => setTip(null);
    return { onMouseEnter: show, onFocus: show, onMouseLeave: hide, onBlur: hide };
  };
  const items = NAV.filter((n) => can(n.perm));
  const mobile = items.filter((n) => MOBILE.includes(n.route)).slice(0, 4);
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [fullRoute]);

  return (
    <div className={`shell ${open ? '' : 'closed'}`}>
      <aside className="side">
        <div className="side-head">
          <Brand />
          <button type="button" className="side-toggle" onClick={toggle} aria-expanded={open} aria-controls="side-nav" aria-label={open ? 'Menüyü kapat' : 'Menüyü aç'} title={`${open ? 'Menüyü kapat' : 'Menüyü aç'} (${shortcut})`}>
            {open ? <PanelLeftClose size={14} strokeWidth={1.25} /> : <PanelLeftOpen size={14} strokeWidth={1.25} />}
          </button>
        </div>
        <nav id="side-nav" aria-label="Ana menü" onScroll={() => setTip(null)}>
          {items.map((n) => (
            <a key={n.route} href={`#${n.route}`} className={`${route === n.route ? 'on' : ''} ${n.soon ? 'soon-item' : ''}`} aria-current={route === n.route ? 'page' : undefined} title={open && n.soon ? `Yakında · Jira ${n.soon}` : undefined} {...tipFor(n.soon ? `${n.label} · yakında` : n.label)}>
              <n.icon size={16} strokeWidth={1.25} aria-hidden="true" />
              <span>{n.label}</span>
            </a>
          ))}
        </nav>
        {open ? (
          <div className="me">
            <Avatar name={user.fullName} tone={toneOf(user.id)} />
            <div>
              <strong>{user.fullName}</strong>
              <small>{ROLE_LABELS[user.role]}</small>
            </div>
            <button className="icon-btn plain small" onClick={logout} aria-label="Çıkış yap" title="Çıkış yap">
              <LogOut size={16} strokeWidth={1.25} />
            </button>
          </div>
        ) : (
          <button type="button" className="me-closed" onClick={toggle} aria-label={`${user.fullName}: menüyü aç`} {...tipFor(`${user.fullName} · ${ROLE_LABELS[user.role]}`)}>
            <Avatar name={user.fullName} tone={toneOf(user.id)} size="lg" />
          </button>
        )}
        {tip && <span className="side-tip" role="tooltip" style={{ top: tip.top }}>{tip.text}</span>}
      </aside>

      <div className="main">
        <div className="topbar">
          {IS_DEMO && <span className="demo-tag">Önizleme · örnek veriler</span>}
          <NotificationBell />
          <ThemeToggle theme={theme} onChange={onTheme} />
          <button className="icon-btn mobile-only" onClick={logout} aria-label="Çıkış yap">
            <LogOut size={16} strokeWidth={1.5} />
          </button>
        </div>
        {children}
      </div>

      <nav className="pillbar" aria-label="Alt menü">
        {mobile.map((n) => (
          <a key={n.route} href={`#${n.route}`} className={route === n.route ? 'on' : ''} aria-current={route === n.route ? 'page' : undefined}>
            <n.icon size={20} strokeWidth={1.25} aria-hidden="true" />
            <span>{n.short}</span>
          </a>
        ))}
        <a href="#" className={menu ? 'on' : ''} onClick={(e) => { e.preventDefault(); setMenu(!menu); }} aria-expanded={menu}>
          <Menu size={20} strokeWidth={1.25} aria-hidden="true" />
          <span>Menü</span>
        </a>
      </nav>
      {menu && (
        <div className="menu-sheet" onClick={() => setMenu(false)}>
          <nav aria-label="Tüm bölümler" onClick={(e) => e.stopPropagation()}>
            {items.map((n) => (
              <a key={n.route} href={`#${n.route}`} className={`${route === n.route ? 'on' : ''} ${n.soon ? 'soon-item' : ''}`}>
                <n.icon size={18} strokeWidth={1.25} aria-hidden="true" />
                <span>{n.label}</span>
              </a>
            ))}
            <div className="me">
              <Avatar name={user.fullName} tone={toneOf(user.id)} />
              <div><strong>{user.fullName}</strong><small>{ROLE_LABELS[user.role]}</small></div>
            </div>
          </nav>
        </div>
      )}
    </div>
  );
}

export function Soon({ item }: { item: string }) {
  const n = NAV.find((x) => x.route === item);
  return (
    <section className="page">
      <div className="glass card soon">
        {n && <n.icon size={28} strokeWidth={1.25} aria-hidden="true" />}
        <h1>{n?.label ?? 'Sayfa bulunamadı'}</h1>
        {n?.soon ? <p className="muted">Bu ekran Jira {n.soon} görevinde geliştirilecek.</p> : <a className="btn" href="#pano">Genel Bakış'a dön</a>}
      </div>
    </section>
  );
}
