import { useState, type FormEvent } from 'react';
import { useRouteLoaderData } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, UserPlus } from 'lucide-react';
import { adminApi, ApiError, type ManagedUser } from '../lib/api.ts';
import type { SessionUser } from '../lib/auth-client.ts';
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
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Users</h2>
          <p className="text-sm text-muted-foreground">
            Create agent accounts and control who can reach ResolveHQ.
          </p>
        </div>
        <Button
          onClick={() => setCreating((value) => !value)}
          variant={creating ? 'outline' : 'default'}
        >
          <UserPlus className="size-4" />
          {creating ? 'Cancel' : 'Add user'}
        </Button>
      </div>

      {creating ? (
        <CreateUserForm
          pending={createUser.isPending}
          onSubmit={(values) => createUser.mutate(values)}
        />
      ) : null}

      {notice ? (
        <p className="text-sm text-emerald-700" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Search className="size-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by email"
          aria-label="Search users"
          className="max-w-sm"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Team</CardTitle>
          <CardDescription>
            {users.data ? `${users.data.total} account(s)` : 'Loading…'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {users.isPending ? <p className="text-sm text-muted-foreground">Loading users…</p> : null}
          {users.isError ? (
            <p className="text-sm text-destructive" role="alert">
              Could not load users.
            </p>
          ) : null}
          {users.data && users.data.users.length === 0 ? (
            <p className="text-sm text-muted-foreground">No users match this search.</p>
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
    <Card>
      <CardHeader>
        <CardTitle>New user</CardTitle>
        <CardDescription>The new account can sign in immediately.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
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
            <select
              id="new-role"
              value={role}
              onChange={(event) => setRole(event.target.value as 'admin' | 'agent')}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="agent">Agent</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <Button type="submit" disabled={pending || !name || !email || !password}>
            {pending ? 'Creating…' : 'Create user'}
          </Button>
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
      <div className="flex flex-col gap-1">
        <span className="font-medium">
          {user.name}
          {isSelf ? (
            <span className="ml-2 text-xs font-normal text-muted-foreground">(you)</span>
          ) : null}
        </span>
        <span className="text-sm text-muted-foreground">{user.email}</span>
        {user.banned ? (
          <span className="text-sm text-muted-foreground">
            Deactivated{user.banReason ? `: ${user.banReason}` : ''}
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        <Badge variant={user.role === 'admin' ? 'default' : 'secondary'}>
          {user.role ?? 'none'}
        </Badge>
        <select
          aria-label={`Role for ${user.email}`}
          value={user.role ?? 'agent'}
          disabled={roleLocked}
          title={roleLocked ? 'You cannot change your own role' : undefined}
          onChange={(event) => onChangeRole(event.target.value as 'admin' | 'agent')}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
        >
          <option value="agent">Agent</option>
          <option value="admin">Admin</option>
        </select>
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
