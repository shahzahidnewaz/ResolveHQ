import { useState, type FormEvent } from 'react';
import { useRouteLoaderData } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Search, UserPlus, Users as UsersIcon } from 'lucide-react';
import { adminApi, ApiError, type ManagedUser } from '../lib/api.ts';
import type { SessionUser } from '../lib/auth-client.ts';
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

export function AdminUsersPage() {
  const queryClient = useQueryClient();
  const currentUser = useRouteLoaderData('app') as SessionUser | undefined;
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const users = useQuery({
    queryKey: ['admin', 'users', search],
    queryFn: () => adminApi.listUsers(search ? { search } : undefined),
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
  };

  const createUser = useMutation({
    mutationFn: adminApi.createUser,
    onSuccess: async () => {
      setCreating(false);
      setNotice('User created.');
      setError(null);
      await invalidate();
    },
    onError: (cause) => {
      setError(cause instanceof ApiError ? cause.message : 'Could not create the user.');
    },
  });

  const updateUser = useMutation({
    mutationFn: ({
      userId,
      ...body
    }: { userId: string } & { name?: string; role?: 'admin' | 'agent' }) =>
      adminApi.updateUser(userId, body),
    onSuccess: async () => {
      setNotice('User updated.');
      setError(null);
      await invalidate();
    },
    onError: (cause) => {
      setError(cause instanceof ApiError ? cause.message : 'Could not update the user.');
    },
  });

  const setBanned = useMutation({
    mutationFn: ({ userId, banned }: { userId: string; banned: boolean }) =>
      banned ? adminApi.deactivateUser(userId) : adminApi.reactivateUser(userId),
    onSuccess: async () => {
      setNotice('User updated.');
      setError(null);
      await invalidate();
    },
    onError: (cause) => {
      setError(cause instanceof ApiError ? cause.message : 'Could not update the user.');
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Users"
        description="Create agent accounts and control who can reach ResolveHQ."
        actions={
          <Button
            onClick={() => setCreating((value) => !value)}
            variant={creating ? 'outline' : 'default'}
          >
            <UserPlus className="size-4" />
            {creating ? 'Cancel' : 'Add user'}
          </Button>
        }
      />

      {notice ? (
        <div
          className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300"
          role="status"
        >
          <Check className="size-4" />
          {notice}
        </div>
      ) : null}
      {error ? (
        <div
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          {error}
        </div>
      ) : null}

      {creating ? (
        <CreateUserForm
          pending={createUser.isPending}
          onSubmit={(values) => createUser.mutate(values)}
        />
      ) : null}

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1">
              <CardTitle>Team</CardTitle>
              <CardDescription>
                {users.data ? `${users.data.total} account(s)` : 'Loading…'}
              </CardDescription>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by email"
                aria-label="Search users"
                className="w-full pl-8"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {users.isPending ? (
            <div className="flex flex-col gap-3">
              {[0, 1, 2].map((key) => (
                <Skeleton key={key} className="h-14 w-full rounded-lg" />
              ))}
            </div>
          ) : null}
          {users.isError ? (
            <div
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              role="alert"
            >
              Could not load users.
            </div>
          ) : null}
          {users.data && users.data.users.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-muted">
                <UsersIcon className="size-6 text-muted-foreground" />
              </span>
              <p className="text-sm text-muted-foreground">No users match this search.</p>
            </div>
          ) : null}
          {users.data && users.data.users.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border">
              {users.data.users.map((user) => (
                <UserRow
                  key={user.id}
                  user={user}
                  isSelf={user.id === currentUser?.id}
                  onChangeRole={(role) => updateUser.mutate({ userId: user.id, role })}
                  onToggleBanned={(banned) => setBanned.mutate({ userId: user.id, banned })}
                />
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function CreateUserForm({
  pending,
  onSubmit,
}: {
  pending: boolean;
  onSubmit: (values: {
    name: string;
    email: string;
    password: string;
    role: 'admin' | 'agent';
  }) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'agent'>('agent');

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit({ name, email, password, role });
  }

  return (
    <Card className="border-primary/30">
      <CardHeader>
        <CardTitle>New user</CardTitle>
        <CardDescription>The new account can sign in immediately.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-name">Name</Label>
              <Input
                id="new-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-email">Email</Label>
              <Input
                id="new-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-password">Password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="new-role">Role</Label>
              <NativeSelect
                id="new-role"
                value={role}
                onChange={(event) => setRole(event.target.value as 'admin' | 'agent')}
              >
                <option value="agent">Agent</option>
                <option value="admin">Admin</option>
              </NativeSelect>
            </div>
          </div>

          <div>
            <Button type="submit" disabled={pending || !name || !email || !password}>
              {pending ? 'Creating…' : 'Create user'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function UserRow({
  user,
  isSelf,
  onChangeRole,
  onToggleBanned,
}: {
  user: ManagedUser;
  isSelf: boolean;
  onChangeRole: (role: 'admin' | 'agent') => void;
  onToggleBanned: (banned: boolean) => void;
}) {
  const roleLocked = isSelf;

  return (
    <li className="flex flex-wrap items-center justify-between gap-4 py-4">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center gap-2 font-medium">
          {user.name}
          {isSelf ? (
            <span className="text-xs font-normal text-muted-foreground">(you)</span>
          ) : null}
        </span>
        <span className="truncate text-sm text-muted-foreground">{user.email}</span>
        {user.banned ? (
          <span className="text-sm text-muted-foreground">
            Deactivated{user.banReason ? `: ${user.banReason}` : ''}
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <NativeSelect
          aria-label={`Role for ${user.email}`}
          value={user.role ?? 'agent'}
          disabled={roleLocked}
          className="h-8 w-auto text-xs"
          title={roleLocked ? 'You cannot change your own role' : undefined}
          onChange={(event) => onChangeRole(event.target.value as 'admin' | 'agent')}
        >
          <option value="agent">Agent</option>
          <option value="admin">Admin</option>
        </NativeSelect>
        <Button
          variant="outline"
          size="sm"
          disabled={isSelf}
          title={isSelf ? 'You cannot deactivate your own account' : undefined}
          onClick={() => onToggleBanned(!user.banned)}
        >
          {user.banned ? 'Reactivate' : 'Deactivate'}
        </Button>
      </div>
    </li>
  );
}
