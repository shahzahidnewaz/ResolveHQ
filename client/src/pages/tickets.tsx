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
import { Input } from '../components/ui/input.tsx';
import { Label } from '../components/ui/label.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card.tsx';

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
            className="font-medium underline-offset-4 hover:underline"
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
          <span className="text-sm text-muted-foreground">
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
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Tickets</h2>
        <p className="text-sm text-muted-foreground">
          Every support request from students, newest first.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
          <CardDescription>
            Filtering and sorting run on the server, so results span every page.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="filter-search">Search</Label>
              <Input
                id="filter-search"
                value={search}
                placeholder="Subject, name or email"
                onChange={(event) => {
                  applyFilters({ status, category, search: event.target.value });
                }}
                className="w-full sm:w-64"
              />
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="filter-status">Status</Label>
              <select
                id="filter-status"
                value={status}
                onChange={(event) => {
                  applyFilters({
                    status: event.target.value as TicketStatus | '',
                    category,
                    search,
                  });
                }}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All statuses</option>
                {TICKET_STATUSES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="filter-category">Category</Label>
              <select
                id="filter-category"
                value={category}
                onChange={(event) => {
                  applyFilters({
                    status,
                    category: event.target.value as TicketCategory | '',
                    search,
                  });
                }}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All categories</option>
                {TICKET_CATEGORIES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            {hasFilters ? (
              <Button
                variant="outline"
                onClick={() => {
                  applyFilters({ status: '', category: '', search: '' });
                }}
              >
                Clear
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>All tickets</CardTitle>
          <CardDescription>
            {tickets.isPending ? 'Loading…' : `${total} ticket${total === 1 ? '' : 's'}`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {tickets.isError ? (
            <p className="text-sm text-destructive" role="alert">
              Could not load tickets.
            </p>
          ) : null}

          {!tickets.isPending && !tickets.isError && rows.length === 0 ? (
            <div
              className="flex flex-col items-center gap-2 py-12 text-center"
              data-testid="no-results"
            >
              <p className="font-medium">No tickets found</p>
              <p className="text-sm text-muted-foreground">
                {hasFilters
                  ? 'No tickets match the current filters. Try clearing them.'
                  : 'No tickets have been created yet.'}
              </p>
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
                        <th key={header.id} className="py-3 pr-4 font-medium">
                          {header.isPlaceholder ? null : (
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 hover:text-foreground"
                              onClick={header.column.getToggleSortingHandler()}
                            >
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              {header.column.getIsSorted() === 'asc' ? '↑' : null}
                              {header.column.getIsSorted() === 'desc' ? '↓' : null}
                            </button>
                          )}
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.map((row) => (
                    <tr key={row.id} className="border-b border-border last:border-0">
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
            <div className="flex items-center justify-between pt-4">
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
