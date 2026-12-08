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
    <div className="flex flex-col gap-8">
      <p className="text-muted-foreground">AI-powered ticket management for student support.</p>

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
          <CardTitle>Getting started</CardTitle>
          <CardDescription>
            Your account is ready. Ticket management, email intake and AI classification arrive in
            the phases that follow.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Administrators can create and manage team accounts from the Users page.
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
