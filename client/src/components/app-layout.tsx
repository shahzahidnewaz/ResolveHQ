import { useState } from 'react';
import { Link, NavLink, Outlet, useLoaderData, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, LayoutDashboard, LifeBuoy, LogOut, Menu, Ticket, Users, X } from 'lucide-react';
import { authClient, type SessionUser } from '../lib/auth-client.ts';
import { useMediaQuery } from '../lib/use-media-query.ts';
import { ThemeToggle } from './theme-toggle.tsx';
import { ErrorAlert } from './error-alert.tsx';
import { Avatar, AvatarFallback } from './ui/avatar.tsx';
import { Badge } from './ui/badge.tsx';
import { Button } from './ui/button.tsx';

type NavItem = {
  to: string;
  label: string;
  icon: typeof Ticket;
  adminOnly: boolean;
};

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, adminOnly: false },
  { to: '/tickets', label: 'Tickets', icon: Ticket, adminOnly: false },
  { to: '/admin/knowledge', label: 'Knowledge', icon: BookOpen, adminOnly: true },
  { to: '/admin/users', label: 'Users', icon: Users, adminOnly: true },
];

export function AppLayout() {
  const user = useLoaderData() as SessionUser;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);

  const isAdmin = user.role === 'admin';
  const items = NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  const isMobile = useMediaQuery('(max-width: 1023px)');

  async function handleSignOut() {
    setSigningOut(true);
    setSignOutFailed(false);
    try {
      const { error } = await authClient.signOut();
      if (error) throw error;
    } catch {
      // The session is still alive on the server, so don't pretend it ended.
      setSignOutFailed(true);
      setSigningOut(false);
      return;
    }
    queryClient.clear();
    await navigate('/login', { replace: true });
  }

  return (
    <div className="min-h-screen bg-muted/30">
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-3 px-4 sm:px-6">
          {isMobile ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </Button>
          ) : null}

          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <LifeBuoy className="size-4" />
            </span>
            <h1 className="text-lg font-semibold tracking-tight">ResolveHQ</h1>
          </Link>

          {!isMobile ? (
            <nav className="ml-4 flex items-center gap-1">
              {items.map((item) => (
                <NavItemLink key={item.to} item={item} />
              ))}
            </nav>
          ) : null}

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <div className="hidden items-center gap-2.5 sm:flex">
              <Avatar className="size-8">
                <AvatarFallback className="text-xs font-medium">
                  {initials(user.name)}
                </AvatarFallback>
              </Avatar>
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium" data-testid="current-user">
                  {user.name}
                </span>
                {user.role && user.role.toLowerCase() !== user.name.trim().toLowerCase() ? (
                  <Badge variant="secondary" className="capitalize">
                    {user.role}
                  </Badge>
                ) : null}
              </div>
            </div>
            <ThemeToggle />
            <Button variant="outline" onClick={handleSignOut} disabled={signingOut}>
              <LogOut className="size-4" />
              Sign out
            </Button>
          </div>
        </div>
      </header>

      {isMobile && menuOpen ? (
        <div className="border-b border-border bg-background">
          <nav className="mx-auto flex w-full max-w-7xl flex-col gap-1 p-3">
            {items.map((item) => (
              <NavItemLink key={item.to} item={item} onNavigate={() => setMenuOpen(false)} />
            ))}
          </nav>
        </div>
      ) : null}

      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        {signOutFailed ? (
          <div className="mb-6">
            <ErrorAlert message="Could not sign you out. You are still signed in." />
          </div>
        ) : null}
        <Outlet />
      </main>
    </div>
  );
}

function NavItemLink({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const Icon = item.icon;

  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      onClick={onNavigate}
      className={({ isActive }) =>
        `inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
          isActive
            ? 'bg-primary/10 text-primary'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
        }`
      }
    >
      <Icon className="size-4" />
      {item.label}
    </NavLink>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();

  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}
