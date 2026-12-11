import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from './ui/button.tsx';

export function ErrorAlert({
  message,
  onRetry,
  retrying = false,
}: {
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
      role="alert"
    >
      <span className="flex min-w-0 items-start gap-2">
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
        <span className="break-words">{message}</span>
      </span>
      {onRetry ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
          <RefreshCw className={retrying ? 'size-3.5 animate-spin' : 'size-3.5'} />
          Try again
        </Button>
      ) : null}
    </div>
  );
}
