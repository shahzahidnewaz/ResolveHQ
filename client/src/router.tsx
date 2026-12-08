import { createBrowserRouter, redirect } from 'react-router';
import { getSessionUser } from './lib/auth-client.ts';
import { AppLayout } from './components/app-layout.tsx';
import { DashboardPage } from './pages/dashboard.tsx';
import { LoginPage } from './pages/login.tsx';

export const router = createBrowserRouter([
  {
    path: '/login',
    Component: LoginPage,
    loader: async () => ((await getSessionUser()) ? redirect('/') : null),
  },
  {
    path: '/',
    Component: AppLayout,
    loader: async () => (await getSessionUser()) ?? redirect('/login'),
    children: [{ index: true, Component: DashboardPage }],
  },
  {
    path: '*',
    loader: () => redirect('/'),
  },
]);
