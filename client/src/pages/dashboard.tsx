import { useQuery } from '@tanstack/react-query';
import { Activity, Database, Server } from 'lucide-react';
import { api, type HealthResponse } from '../lib/api.ts';
import { Badge } from '../components/ui/badge.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card.tsx';

export function DashboardPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: api.health,
    refetchInterval: 15_000,
  });

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 p-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight">ResolveHQ</h1>
        <p className="text-muted-foreground">
          AI-powered ticket management for student support.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <Activity className="size-4" />
              Service status
            </CardDescription>
            <CardTitle>
              {health.isPending ? (
                'Checking…'
              ) : health.isError ? (
                'Unreachable'
              ) : (
                <StatusBadge health={health.data} />
              )}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <Database className="size-4" />
              Database
            </CardDescription>
            <CardTitle>{health.data?.database ?? '—'}</CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <Server className="size-4" />
              Uptime
            </CardDescription>
            <CardTitle>
              {health.data ? `${Math.floor(health.data.uptimeSeconds / 60)} min` : '—'}
            </CardTitle>
          </CardHeader>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Project setup</CardTitle>
          <CardDescription>
            Phase 1 of the implementation plan: the app runs, CI passes, and the README explains how
            to start it.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Authentication, ticket management, email intake and AI classification land in the phases
          that follow.
        </CardContent>
      </Card>
    </div>
  );
}

function StatusBadge({ health }: { health: HealthResponse | undefined }) {
  if (!health) return <span>Unknown</span>;

  return (
    <Badge variant={health.status === 'ok' ? 'success' : 'warning'}>{health.status}</Badge>
  );
}
