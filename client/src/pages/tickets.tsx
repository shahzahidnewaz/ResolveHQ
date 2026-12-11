import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, Search, TicketIcon, X } from 'lucide-react';
import {
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  ticketsApi,
  type AiStatus,
  type TicketCategory,
  type TicketStatus,
  type TicketSummary,
} from '../lib/api.ts';
import { Badge } from '../components/ui/badge.tsx';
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
import { NativeSelect } from '../components/ui/native-select.tsx';
import { Skeleton } from '../components/ui/skeleton.tsx';
import { PageHeader } from '../components/page-header.tsx';
import { ErrorAlert } from '../components/error-alert.tsx';
import { userMessage } from '../lib/errors.ts';

const PAGE_SIZE = 20;

type Filters = {
  status: TicketStatus | '';
  category: TicketCategory | '';
  search: string;
};

export function TicketsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState<Filters>({ status: '', category: '', search: '' });
  const [sorting, setSorting] = useState<SortingState>([{ id: 'createdAt', desc: true }]);
  const [page, setPage] = useState(0);

  const urlStatus = searchParams.get('status');
  const urlCategory = searchParams.get('category');
  const urlSearch = searchParams.get('search') ?? '';

  const status = isTicketStatus(urlStatus) ? urlStatus : filters.status;
  const category = isTicketCategory(urlCategory) ? urlCategory : filters.category;
  const search = urlSearch !== '' ? urlSearch : filters.search;

  useEffect(() => {
    if (urlStatus !== null || urlCategory !== null || urlSearch !== '') {
      setFilters({ status, category, search });
    }
  }, [urlStatus, urlCategory, urlSearch]);

  const sort = sorting[0];

  const tickets = useQuery({
    queryKey: [
      'tickets',
      status,
      category,
      search,
      sort?.id ?? 'createdAt',
      sort?.desc ?? true,
      page,
    ],
    queryFn: () =>
      ticketsApi.list({
        status: status || undefined,
        category: category || undefined,
        search: search.trim() || undefined,
        sortBy: (sort?.id ?? 'createdAt') as 'createdAt' | 'updatedAt' | 'subject',
        sortDirection: sort?.desc ? 'desc' : 'asc',
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }),
  });

  const rows = tickets.data?.tickets ?? [];
  const total = tickets.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const columns = useMemo<ColumnDef<TicketSummary>[]>(
    () => [
      {
        accessorKey: 'subject',
        header: 'Subject',
        cell: ({ row }) => (
          <Link
            to={`/tickets/${row.original.id}`}
            className="font-medium underline-offset-4 transition-colors hover:text-primary hover:underline"
          >
            {row.original.subject}
          </Link>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'assignedCategory',
        header: 'Category',
        cell: ({ row }) => (
          <CategoryBadge
            assigned={row.original.assignedCategory}
            ai={row.original.aiCategory}
            status={row.original.categoryStatus}
          />
        ),
      },
      {
        accessorKey: 'studentEmail',
        header: 'Student',
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {row.original.studentName ?? row.original.studentEmail}
          </span>
        ),
      },
      {
        accessorKey: 'assignedToName',
        header: 'Assigned to',
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {row.original.assignedToName ?? 'Unassigned'}
          </span>
        ),
      },
      {
        accessorKey: 'createdAt',
        header: 'Created',
        cell: ({ row }) => (
          <span className="text-sm whitespace-nowrap text-muted-foreground">
            {formatDate(row.original.createdAt)}
          </span>
        ),
      },
    ],
    [],
  );

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
    manualFiltering: true,
    pageCount,
  });

  const hasFilters = status !== '' || category !== '' || search.trim() !== '';

  function applyFilters(next: Filters) {
    setFilters(next);
    setPage(0);

    const query: Record<string, string> = {};
    if (next.status) query.status = next.status;
    if (next.category) query.category = next.category;
    if (next.search.trim()) query.search = next.search.trim();
    setSearchParams(query);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Tickets"
        description="Every support request from students, newest first."
      />

      <Card>
        <CardHeader className="pb-4">
          <CardTitle>Filters</CardTitle>
          <CardDescription>
            Filtering and sorting run on the server, so results span every page.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:max-w-xs">
              <Label htmlFor="filter-search">Search</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="filter-search"
                  value={search}
                  placeholder="Subject, name or email"
                  onChange={(event) => {
                    applyFilters({ status, category, search: event.target.value });
                  }}
                  className="w-full pl-8"
                />
              </div>
            </div>

            <div className="flex min-w-[10rem] flex-col gap-2">
              <Label htmlFor="filter-status">Status</Label>
              <NativeSelect
                id="filter-status"
                value={status}
                onChange={(event) => {
                  applyFilters({
                    status: event.target.value as TicketStatus | '',
                    category,
                    search,
                  });
                }}
              >
                <option value="">All statuses</option>
                {TICKET_STATUSES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="flex min-w-[12rem] flex-col gap-2">
              <Label htmlFor="filter-category">Category</Label>
              <NativeSelect
                id="filter-category"
                value={category}
                onChange={(event) => {
                  applyFilters({
                    status,
                    category: event.target.value as TicketCategory | '',
                    search,
                  });
                }}
              >
                <option value="">All categories</option>
                {TICKET_CATEGORIES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </NativeSelect>
            </div>

            {hasFilters ? (
              <Button
                variant="ghost"
                onClick={() => {
                  applyFilters({ status: '', category: '', search: '' });
                }}
              >
                <X className="size-4" />
                Clear
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>All tickets</CardTitle>
            <span className="text-sm text-muted-foreground">
              {tickets.isPending
                ? 'Loading…'
                : tickets.data
                  ? `${total} ticket${total === 1 ? '' : 's'}`
                  : null}
            </span>
          </div>
        </CardHeader>
        <CardContent>
          {tickets.isError ? (
            <ErrorAlert
              message={`Could not load tickets. ${userMessage(tickets.error, '')}`}
              onRetry={() => void tickets.refetch()}
              retrying={tickets.isFetching}
            />
          ) : null}

          {tickets.isPending ? (
            <div className="flex flex-col gap-2">
              {[0, 1, 2, 3, 4].map((key) => (
                <Skeleton key={key} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          ) : null}

          {!tickets.isPending && !tickets.isError && rows.length === 0 ? (
            <div
              className="flex flex-col items-center gap-3 py-16 text-center"
              data-testid="no-results"
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-muted">
                <TicketIcon className="size-6 text-muted-foreground" />
              </span>
              <div className="flex flex-col gap-1">
                <p className="font-medium">No tickets found</p>
                <p className="text-sm text-muted-foreground">
                  {hasFilters
                    ? 'No tickets match the current filters. Try clearing them.'
                    : 'No tickets have been created yet.'}
                </p>
              </div>
              {hasFilters ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    applyFilters({ status: '', category: '', search: '' });
                  }}
                >
                  Clear filters
                </Button>
              ) : null}
            </div>
          ) : null}

          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <tr key={headerGroup.id} className="border-b border-border">
                      {headerGroup.headers.map((header) => (
                        <th
                          key={header.id}
                          className="py-2.5 pr-4 text-xs font-medium tracking-wide text-muted-foreground uppercase"
                        >
                          {header.isPlaceholder ? null : (
                            <button
                              type="button"
                              className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
                              onClick={header.column.getToggleSortingHandler()}
                            >
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              {header.column.getIsSorted() === 'asc' ? (
                                <ArrowUp className="size-3.5" />
                              ) : header.column.getIsSorted() === 'desc' ? (
                                <ArrowDown className="size-3.5" />
                              ) : (
                                <ArrowUpDown className="size-3.5 opacity-40" />
                              )}
                            </button>
                          )}
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      className="border-b border-border transition-colors last:border-0 hover:bg-accent/50"
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="py-3 pr-4">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {pageCount > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
              <span className="text-sm text-muted-foreground">
                Page {page + 1} of {pageCount}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 0}
                  onClick={() => setPage((current) => Math.max(0, current - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= pageCount - 1}
                  onClick={() => setPage((current) => Math.min(pageCount - 1, current + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function StatusBadge({ status }: { status: TicketStatus }) {
  const variant = status === 'Open' ? 'warning' : status === 'Resolved' ? 'success' : 'secondary';
  return <Badge variant={variant}>{status}</Badge>;
}

function isTicketStatus(value: string | null): value is TicketStatus {
  return value !== null && (TICKET_STATUSES as readonly string[]).includes(value);
}

function isTicketCategory(value: string | null): value is TicketCategory {
  return value !== null && (TICKET_CATEGORIES as readonly string[]).includes(value);
}

function CategoryBadge({
  assigned,
  ai,
  status,
}: {
  assigned: TicketCategory | null;
  ai: TicketCategory | null;
  status: AiStatus;
}) {
  if (status === 'pending' && !assigned) {
    return <Badge variant="outline">Pending</Badge>;
  }
  if (status === 'failed' && !assigned) {
    return <Badge variant="destructive">Failed</Badge>;
  }

  return <Badge variant="secondary">{assigned ?? ai ?? 'Uncategorised'}</Badge>;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
