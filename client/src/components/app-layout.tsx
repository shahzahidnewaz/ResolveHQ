import { useState } from 'react';
import { Link, Outlet, useLoaderData, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, LogOut, Ticket, Users } from 'lucide-react';
import { authClient, type SessionUser } from '../lib/auth-client.ts';
import { Button } from './ui/button.tsx';

export function AppLayout() {
  const user = useLoaderData() as SessionUser;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await authClient.signOut();
    } finally {
      queryClient.clear();
      await navigate('/login', { replace: true });
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">ResolveHQ</h1>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/tickets"
            className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-accent"
          >
            <Ticket className="size-4" />
            Tickets
          </Link>
          {user.role === 'admin' ? (
            <>
              <Link
                to="/admin/knowledge"
                className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                <BookOpen className="size-4" />
                Knowledge
              </Link>
              <Link
                to="/admin/users"
                className="inline-flex items-center gap-2 rounded-md border border-input px-3 py-1.5 text-xs font-medium hover:bg-accent"
              >
                <Users className="size-4" />
                Users
              </Link>
            </>
          ) : null}
          <span className="text-sm text-muted-foreground" data-testid="current-user">
            {user.name}
          </span>
          <Button variant="outline" size="sm" onClick={handleSignOut} disabled={signingOut}>
            <LogOut className="size-4" />
            Sign out
          </Button>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
