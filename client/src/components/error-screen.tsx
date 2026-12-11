import type { ReactNode } from 'react';
import { AlertTriangle, WifiOff } from 'lucide-react';

export function ErrorScreen({
  title,
  message,
  offline = false,
  details,
  children,
}: {
  title: string;
  message: string;
  offline?: boolean;
  details?: string;
  children: ReactNode;
}) {
  const Icon = offline ? WifiOff : AlertTriangle;

  return (
    <div
      className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-6 text-center"
      role="alert"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-destructive/10">
        <Icon className="size-6 text-destructive" />
      </span>
      <div className="flex max-w-md flex-col gap-2">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">{children}</div>
      {/* Stack traces help while developing and mean nothing to an agent. */}
      {import.meta.env.DEV && details ? (
        <pre className="mt-2 max-h-48 w-full max-w-2xl overflow-auto rounded-lg bg-muted p-3 text-left text-xs">
          {details}
        </pre>
      ) : null}
    </div>
  );
}
