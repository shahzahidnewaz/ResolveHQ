import { useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { AlertCircle, LifeBuoy, Loader2, Lock, Mail } from 'lucide-react';
import { authClient } from '../lib/auth-client.ts';
import { NETWORK_MESSAGE } from '../lib/errors.ts';
import { Button } from '../components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card.tsx';
import { Input } from '../components/ui/input.tsx';
import { Label } from '../components/ui/label.tsx';

function signInErrorMessage(status: number | undefined): string {
  if (status === 401) return 'Invalid email or password.';
  if (status === 403) return 'This account has been deactivated.';
  if (status === 429) return 'Too many sign-in attempts. Wait a moment and try again.';
  if (status !== undefined && status >= 500) {
    return 'The server is temporarily unavailable. Please try again shortly.';
  }
  return 'Sign-in failed. Please try again.';
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const sessionExpired = Boolean(
    (location.state as { sessionExpired?: boolean } | null)?.sessionExpired,
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    try {
      const { error: signInError } = await authClient.signIn.email({ email, password });
      if (signInError) {
        setError(signInErrorMessage(signInError.status));
        return;
      }
      await navigate('/', { replace: true });
    } catch {
      setError(NETWORK_MESSAGE);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between bg-zinc-950 p-10 text-zinc-50 lg:flex dark:bg-zinc-950">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-xl bg-white/15 backdrop-blur-sm">
            <LifeBuoy className="size-5" />
          </span>
          <span className="text-lg font-semibold tracking-tight">ResolveHQ</span>
        </div>

        <div className="flex max-w-md flex-col gap-4">
          <h2 className="text-3xl font-semibold tracking-tight text-balance">
            Every student email, triaged and answered.
          </h2>
          <p className="text-sm leading-relaxed text-zinc-300">
            Tickets arrive from the help desk inbox. Claude classifies and summarises each one, and
            drafts replies grounded in your knowledge base. Every reply is approved by an agent
            before it is sent.
          </p>
        </div>

        <p className="text-xs text-zinc-500">Student support, handled.</p>
      </div>

      <div className="flex items-center justify-center bg-background p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <LifeBuoy className="size-5" />
            </span>
            <span className="text-lg font-semibold tracking-tight">ResolveHQ</span>
          </div>

          <Card className="border-border/60">
            <CardHeader>
              <CardTitle className="text-lg">Sign in to ResolveHQ</CardTitle>
              <CardDescription>Use the account your administrator created for you.</CardDescription>
            </CardHeader>
            <CardContent>
              {sessionExpired ? (
                <p
                  className="mb-4 rounded-lg border border-border bg-muted px-3 py-2.5 text-sm"
                  role="status"
                >
                  Your session has ended. Sign in again to continue.
                </p>
              ) : null}
              <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="email">Email</Label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      className="h-10 pl-9"
                      placeholder="you@example.com"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="h-10 pl-9"
                      placeholder="••••••••"
                    />
                  </div>
                </div>

                {error ? (
                  <div
                    className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
                    role="alert"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <span>{error}</span>
                  </div>
                ) : null}

                <Button
                  type="submit"
                  className="h-10 w-full"
                  disabled={pending || !email || !password}
                >
                  {pending ? (
                    <>
                      <Loader2 className="size-4 animate-spin" />
                      Signing in…
                    </>
                  ) : (
                    'Sign in'
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
