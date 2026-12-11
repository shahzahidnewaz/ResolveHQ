import { createBrowserRouter, redirect } from 'react-router';
import { getSessionUser } from './lib/auth-client.ts';
import { AppLayout } from './components/app-layout.tsx';
import { RouteError } from './components/route-error.tsx';
import { DashboardPage } from './pages/dashboard.tsx';
import { LoginPage } from './pages/login.tsx';
import { AdminUsersPage } from './pages/admin-users.tsx';
import { AdminKnowledgePage } from './pages/admin-knowledge.tsx';
import { TicketsPage } from './pages/tickets.tsx';
import { TicketDetailPage } from './pages/ticket-detail.tsx';

async function requireAdmin() {
  const user = await getSessionUser();
  if (!user) throw redirect('/login');
  if (user.role !== 'admin') throw redirect('/');
  return null;
}

export const router = createBrowserRouter([
  {
    path: '/login',
    Component: LoginPage,
    ErrorBoundary: RouteError,
    loader: async () => ((await getSessionUser()) ? redirect('/') : null),
  },
  {
    path: '/',
    id: 'app',
    Component: AppLayout,
    ErrorBoundary: RouteError,
    loader: async () => (await getSessionUser()) ?? redirect('/login'),
    children: [
      {
        // A page that fails keeps the header and navigation around its error.
        ErrorBoundary: RouteError,
        children: [
          { index: true, Component: DashboardPage },
          { path: 'tickets', Component: TicketsPage },
          { path: 'tickets/:ticketId', Component: TicketDetailPage },
          { path: 'admin/users', Component: AdminUsersPage, loader: requireAdmin },
          { path: 'admin/knowledge', Component: AdminKnowledgePage, loader: requireAdmin },
        ],
      },
    ],
  },
  {
    path: '*',
    loader: () => redirect('/'),
  },
]);
