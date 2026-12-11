import { useEffect } from 'react';
import { useRevalidator, useRouteError } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { isRetryable, userMessage } from '../lib/errors.ts';
import { ErrorScreen } from './error-screen.tsx';
import { Button } from './ui/button.tsx';

const AUTO_RETRY_MS = 5_000;

/** Shown when a route loader or a page throws. */
export function RouteError() {
  const error = useRouteError();
  const { revalidate, state } = useRevalidator();
  const connectionProblem = isRetryable(error);

  useEffect(() => {
    if (!connectionProblem) return;

    // Recover without a click once the server or the network is back.
    const retry = () => void revalidate();
    const timer = window.setInterval(retry, AUTO_RETRY_MS);
    window.addEventListener('online', retry);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', retry);
    };
  }, [connectionProblem, revalidate]);

  if (connectionProblem) {
    return (
      <ErrorScreen
        offline
        title="Cannot connect to ResolveHQ"
        message={`${userMessage(error, '')} This page will reconnect automatically.`}
      >
        <Button onClick={() => void revalidate()} disabled={state === 'loading'}>
          <RefreshCw className={state === 'loading' ? 'size-4 animate-spin' : 'size-4'} />
          Try again
        </Button>
      </ErrorScreen>
    );
  }

  return (
    <ErrorScreen
      title="Something went wrong"
      message={userMessage(
        error,
        'This page hit an unexpected problem. Reloading usually fixes it.',
      )}
      details={error instanceof Error ? error.stack : undefined}
    >
      <Button onClick={() => window.location.reload()}>Reload page</Button>
      <Button variant="outline" onClick={() => window.location.assign('/')}>
        Go to dashboard
      </Button>
    </ErrorScreen>
  );
}
