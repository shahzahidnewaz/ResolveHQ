import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Activity, Clock, Database, Inbox, MessageSquare, Server, Sparkles } from 'lucide-react';
import {
  api,
  dashboardApi,
  type HealthResponse,
  type TicketCategory,
  type TicketStatus,
} from '../lib/api.ts';
import { Badge } from '../components/ui/badge.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card.tsx';

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
] as const;

export function DashboardPage() {
  const [days, setDays] = useState(30);

  const health = useQuery({
    queryKey: ['health'],
    queryFn: api.health,
    refetchInterval: 15_000,
  });

  const stats = useQuery({
    queryKey: ['dashboard', days],
    queryFn: () => dashboardApi.stats(days),
  });

  const data = stats.data;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-2xl font-semibold tracking-tight">Dashboard</h2>
          <p className="text-sm text-muted-foreground">
            Ticket volume and progress for the last {days} days.
          </p>
        </div>

        <div className="flex gap-1 rounded-md border border-input p-1">
          {RANGES.map((range) => (
            <button
              key={range.days}
              type="button"
              onClick={() => setDays(range.days)}
              aria-pressed={days === range.days}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                days === range.days
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              }`}
            >
              {range.label}
            </button>
          ))}
        </div>
      </div>

      {stats.isError ? (
        <p className="text-sm text-destructive" role="alert">
          Could not load the dashboard figures.
        </p>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <Inbox className="size-4" />
              Tickets
            </CardDescription>
            <CardTitle data-testid="stat-total">
              {stats.isPending ? '—' : (data?.total ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Created in the last {days} days.
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <Clock className="size-4" />
              Average response
            </CardDescription>
            <CardTitle data-testid="stat-response-time">
              {stats.isPending ? '—' : formatHours(data?.responseTime.averageHours)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {data ? `Across ${data.responseTime.resolvedCount} closed tickets.` : ' '}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <Sparkles className="size-4" />
              Suggested replies
            </CardDescription>
            <CardTitle data-testid="stat-suggestions">
              {stats.isPending ? '—' : (data?.suggestions.total ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {data ? `${data.suggestions.sent} sent, ${data.suggestions.discarded} discarded.` : ' '}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <MessageSquare className="size-4" />
              Sent unchanged
            </CardDescription>
            <CardTitle data-testid="stat-sent-unchanged">
              {stats.isPending
                ? '—'
                : percentage(data?.suggestions.sentUnchanged, data?.suggestions.sent)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {data ? `${data.suggestions.unanswered} drafts were not answerable.` : ' '}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Tickets by status</CardTitle>
            <CardDescription>
              Each figure links to the ticket list filtered the same way.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2">
              {(data?.statuses ?? []).map((entry) => (
                <li key={entry.status}>
                  <Link
                    to={ticketListLink({ status: entry.status })}
                    className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm hover:bg-accent"
                    data-testid={`status-${entry.status}`}
                  >
                    <span className="flex items-center gap-2">
                      <StatusDot status={entry.status} />
                      {entry.status}
                    </span>
                    <span className="font-medium tabular-nums">{entry.count}</span>
                  </Link>
                </li>
              ))}
              {stats.isPending ? <li className="text-sm text-muted-foreground">Loading…</li> : null}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tickets by category</CardTitle>
            <CardDescription>
              The category an agent chose, or the one the AI suggested when no agent has chosen.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2">
              {(data?.categories ?? []).map((entry) => (
                <li key={entry.category}>
                  <Link
                    to={ticketListLink({ category: entry.category })}
                    className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm hover:bg-accent"
                    data-testid={`category-${entry.category}`}
                  >
                    <span>{entry.category}</span>
                    <span className="font-medium tabular-nums">{entry.count}</span>
                  </Link>
                </li>
              ))}
              {data && data.categories[0]!.unclassified > 0 ? (
                <li>
                  <Link
                    to={ticketListLink({})}
                    className="flex items-center justify-between rounded-md border border-dashed border-border px-3 py-2 text-sm text-muted-foreground hover:bg-accent"
                  >
                    <span>Not categorised yet</span>
                    <span className="font-medium tabular-nums">
                      {data.categories[0]!.unclassified}
                    </span>
                  </Link>
                </li>
              ) : null}
              {stats.isPending ? <li className="text-sm text-muted-foreground">Loading…</li> : null}
            </ul>
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Service status</CardTitle>
          <CardDescription>The API the app is talking to.</CardDescription>
        </CardHeader>
        <CardContent>
          <section className="grid gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <Activity className="size-4" />
                Status
              </span>
              {health.isPending ? (
                <span className="text-sm">Checking…</span>
              ) : health.isError ? (
                <span className="text-sm text-destructive">Unreachable</span>
              ) : (
                <StatusBadge health={health.data} />
              )}
            </div>

            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <Database className="size-4" />
                Database
              </span>
              <span className="text-sm">{health.data?.database ?? '—'}</span>
            </div>

            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <Server className="size-4" />
                Uptime
              </span>
              <span className="text-sm">
                {health.data ? `${Math.floor(health.data.uptimeSeconds / 60)} min` : '—'}
              </span>
            </div>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}

function ticketListLink(filters: { status?: TicketStatus; category?: TicketCategory }) {
  const query = new URLSearchParams();
  if (filters.status) query.set('status', filters.status);
  if (filters.category) query.set('category', filters.category);
  const suffix = query.toString();
  return suffix ? `/tickets?${suffix}` : '/tickets';
}

function StatusDot({ status }: { status: TicketStatus }) {
  const variant = status === 'Open' ? 'warning' : status === 'Resolved' ? 'success' : 'secondary';
  return <Badge variant={variant}>{status}</Badge>;
}

function formatHours(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (value < 1) return `${Math.round(value * 60)} min`;
  if (value < 48) return `${value} h`;
  return `${(value / 24).toFixed(1)} days`;
}

function percentage(part: number | undefined, whole: number | undefined): string {
  if (!whole) return '—';
  return `${Math.round(((part ?? 0) / whole) * 100)}%`;
}

function StatusBadge({ health }: { health: HealthResponse | undefined }) {
  if (!health) return <span>Unknown</span>;

  return <Badge variant={health.status === 'ok' ? 'success' : 'warning'}>{health.status}</Badge>;
}
