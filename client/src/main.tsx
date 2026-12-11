import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { router } from './router.tsx';
import { ThemeProvider } from './components/theme-provider.tsx';
import { AppErrorBoundary } from './components/app-error-boundary.tsx';
import { OfflineBanner } from './components/offline-banner.tsx';
import { createQueryClient } from './lib/query-client.ts';
import './styles/index.css';

const queryClient = createQueryClient(() => {
  void router
    .navigate('/login', { replace: true, state: { sessionExpired: true } })
    .then(() => queryClient.clear());
});

const root = document.getElementById('root');
if (!root) throw new Error('Root element #root not found');

createRoot(root).render(
  <StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <RouterProvider router={router} />
          <OfflineBanner />
        </ThemeProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  </StrictMode>,
);
