import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isRetryable, isUnauthorized } from './errors.ts';

const MAX_QUERY_RETRIES = 2;

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  return isRetryable(error) && failureCount < MAX_QUERY_RETRIES;
}

/**
 * Pages show their own errors. The one case handled here for all of them is an
 * expired session, which no page can recover from.
 *
 * Mutations are never retried automatically: sending a reply twice is worse than
 * asking the agent to press the button again.
 */
export function createQueryClient(onSessionExpired: () => void): QueryClient {
  const handleError = (error: unknown) => {
    if (isUnauthorized(error)) onSessionExpired();
  };

  return new QueryClient({
    queryCache: new QueryCache({ onError: handleError }),
    mutationCache: new MutationCache({ onError: handleError }),
    defaultOptions: {
      queries: {
        gcTime: 5 * 60 * 1000,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
      },
    },
  });
}
