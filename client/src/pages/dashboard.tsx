import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowUpRight,
  Clock,
  Database,
  Inbox,
  MessageSquare,
  Server,
  Sparkles,
} from 'lucide-react';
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
import { Skeleton } from '../components/ui/skeleton.tsx';
import { PageHeader } from '../components/page-header.tsx';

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
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Dashboard"
        description={`Ticket volume and progress for the last ${days} days.`}
        actions={
          <div className="flex gap-1 rounded-lg border border-border bg-card p-1 shadow-xs">
            {RANGES.map((range) => (
              <button
                key={range.days}
                type="button"
                onClick={() => setDays(range.days)}
                aria-pressed={days === range.days}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  days === range.days
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                }`}
              >
                {range.label}
              </button>
            ))}
          </div>
        }
      />

      {stats.isError ? (
        <div
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          Could not load the dashboard figures.
        </div>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Inbox}
          label="Tickets"
          value={stats.isPending ? null : (data?.total ?? 0)}
          testId="stat-total"
          footer={stats.isPending ? null : `Created in the last ${days} days.`}
        />

        <StatCard
          icon={Clock}
          label="Average response"
          value={stats.isPending ? null : formatHours(data?.responseTime.averageHours)}
          testId="stat-response-time"
          footer={
            stats.isPending
              ? null
              : data
                ? `Across ${data.responseTime.resolvedCount} closed tickets.`
                : null
          }
        />

        <StatCard
          icon={Sparkles}
          label="Suggested replies"
          value={stats.isPending ? null : (data?.suggestions.total ?? 0)}
          testId="stat-suggestions"
          footer={
            stats.isPending
              ? null
              : data
                ? `${data.suggestions.sent} sent, ${data.suggestions.discarded} discarded.`
                : null
          }
        />

        <StatCard
          icon={MessageSquare}
          label="Sent unchanged"
          value={
            stats.isPending
              ? null
              : percentage(data?.suggestions.sentUnchanged, data?.suggestions.sent)
          }
          testId="stat-sent-unchanged"
          footer={
            stats.isPending
              ? null
              : data
                ? `${data.suggestions.unanswered} drafts were not answerable.`
                : null
          }
        />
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
              {stats.isPending
                ? [0, 1, 2].map((key) => (
                    <li key={key}>
                      <Skeleton className="h-10 w-full rounded-lg" />
                    </li>
                  ))
                : null}
              {(data?.statuses ?? []).map((entry) => (
                <li key={entry.status}>
                  <Link
                    to={ticketListLink({ status: entry.status })}
                    className="group flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-accent"
                    data-testid={`status-${entry.status}`}
                  >
                    <span className="flex items-center gap-2">
                      <StatusDot status={entry.status} />
                      {entry.status}
                    </span>
                    <span className="flex items-center gap-1.5 font-semibold tabular-nums">
                      {entry.count}
                      <ArrowUpRight className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </span>
                  </Link>
                </li>
              ))}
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
              {stats.isPending
                ? [0, 1, 2].map((key) => (
                    <li key={key}>
                      <Skeleton className="h-10 w-full rounded-lg" />
                    </li>
                  ))
                : null}
              {(data?.categories ?? []).map((entry) => (
                <li key={entry.category}>
                  <Link
                    to={ticketListLink({ category: entry.category })}
                    className="group flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-accent"
                    data-testid={`category-${entry.category}`}
                  >
                    <span>{entry.category}</span>
                    <span className="flex items-center gap-1.5 font-semibold tabular-nums">
                      {entry.count}
                      <ArrowUpRight className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </span>
                  </Link>
                </li>
              ))}
              {data && data.categories[0]!.unclassified > 0 ? (
                <li>
                  <Link
                    to={ticketListLink({})}
                    className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-border px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent"
                  >
                    <span>Not categorised yet</span>
                    <span className="font-semibold tabular-nums">
                      {data.categories[0]!.unclassified}
                    </span>
                  </Link>
                </li>
              ) : null}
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
              <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Activity className="size-3.5" />
                Status
              </span>
              {health.isPending ? (
                <Skeleton className="h-5 w-20" />
              ) : health.isError ? (
                <span className="text-sm font-medium text-destructive">Unreachable</span>
              ) : (
                <StatusBadge health={health.data} />
              )}
            </div>

            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Database className="size-3.5" />
                Database
              </span>
              <span className="text-sm font-medium">{health.data?.database ?? '—'}</span>
            </div>

            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Server className="size-3.5" />
                Uptime
              </span>
              <span className="text-sm font-medium">
                {health.data ? `${Math.floor(health.data.uptimeSeconds / 60)} min` : '—'}
              </span>
            </div>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  footer,
  testId,
}: {
  icon: typeof Inbox;
  label: string;
  value: string | number | null;
  footer: string | null;
  testId: string;
}) {
  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardHeader className="pb-3">
        <CardDescription className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide">
          <Icon className="size-3.5" />
          {label}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {value === null ? (
          <Skeleton className="h-8 w-20" />
        ) : (
          <p className="text-3xl font-semibold tracking-tight tabular-nums" data-testid={testId}>
            {value}
          </p>
        )}
        {footer ? <p className="mt-2 text-xs text-muted-foreground">{footer}</p> : null}
      </CardContent>
    </Card>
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
