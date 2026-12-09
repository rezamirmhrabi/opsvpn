import { ReactNode, useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  Globe,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Server,
  Settings,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import { Avatar, Button, cx, Logo } from './ui';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/users', label: 'Users', icon: Users },
  { to: '/sessions', label: 'Live sessions', icon: Activity },
  { to: '/devices', label: 'Devices', icon: Smartphone },
  { to: '/servers', label: 'Servers', icon: Server },
  { to: '/website', label: 'Website & plans', icon: Globe },
  { to: '/audit', label: 'Activity log', icon: ScrollText },
  { to: '/settings', label: 'Settings', icon: Settings },
];

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-1">
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cx(
              'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition',
              isActive ? 'bg-plum-600 text-white shadow-md shadow-plum-600/25' : 'text-ink/70 hover:bg-plum-50 hover:text-ink',
            )
          }
        >
          <Icon className="h-[18px] w-[18px]" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

export function Layout({ user, onLogout, children }: { user: string; onLogout: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  const sidebar = (
    <div className="flex h-full flex-col gap-6 p-5">
      <div className="px-1 pt-1">
        <Logo />
        <p className="mt-2 text-[11px] font-medium text-muted tracking-wide">Admin panel</p>
      </div>
      <Nav onNavigate={() => setOpen(false)} />
      <div className="mt-auto rounded-2xl bg-gradient-to-br from-plum-50 to-blush-100/60 p-3">
        <div className="flex items-center gap-3">
          <Avatar name={user} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold ltr text-start">{user}</p>
            <p className="text-[11px] text-muted">Administrator</p>
          </div>
          <Button variant="ghost" size="icon" onClick={onLogout} title="Log out">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-full">
      <aside className="hidden lg:block w-64 shrink-0 border-e border-line bg-white/80 backdrop-blur sticky top-0 h-screen self-start">{sidebar}</aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-plum-900/30 animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 start-0 w-72 bg-white shadow-pop animate-pop">
            <Button variant="ghost" size="icon" className="absolute top-4 end-3" onClick={() => setOpen(false)}>
              <X className="h-5 w-5" />
            </Button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-line bg-white/90 backdrop-blur px-4 h-14">
          <Button variant="ghost" size="icon" onClick={() => setOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <Logo size="sm" />
          <div className="w-9" />
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
