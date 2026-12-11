import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Mail, Send } from 'lucide-react';
import {
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  suggestionsApi,
  ticketsApi,
  type TicketCategory,
  type TicketStatus,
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
import { Label } from '../components/ui/label.tsx';
import { NativeSelect } from '../components/ui/native-select.tsx';
import { Skeleton } from '../components/ui/skeleton.tsx';
import { Textarea } from '../components/ui/textarea.tsx';
import { AiPanel } from '../components/ai-panel.tsx';
import { SuggestionPanel } from '../components/suggestion-panel.tsx';
import { ErrorAlert } from '../components/error-alert.tsx';
import { ApiError, userMessage } from '../lib/errors.ts';

export function TicketDetailPage() {
  const { ticketId = '' } = useParams();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replySent, setReplySent] = useState(false);

  const ticket = useQuery({
    queryKey: ['ticket', ticketId],
    queryFn: () => ticketsApi.get(ticketId),
    enabled: ticketId !== '',
  });

  const suggestions = useQuery({
    queryKey: ['suggestions', ticketId],
    queryFn: () => suggestionsApi.list(ticketId),
    enabled: ticketId !== '',
  });

  const update = useMutation({
    mutationFn: (body: {
      status?: TicketStatus;
      category?: TicketCategory;
      assignedToId?: string | null;
    }) => ticketsApi.update(ticketId, body),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['ticket', ticketId] });
      await queryClient.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (cause) => {
      setError(userMessage(cause, 'Could not update the ticket.'));
    },
  });

  const reply = useMutation({
    mutationFn: (body: { body: string; status?: TicketStatus }) => ticketsApi.reply(ticketId, body),
    onSuccess: async () => {
      setReplyError(null);
      setReplySent(true);
      setReplyBody('');
      await queryClient.invalidateQueries({ queryKey: ['ticket', ticketId] });
      await queryClient.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (cause) => {
      setReplySent(false);
      setReplyError(userMessage(cause, 'Could not send the reply.'));
    },
  });

  const reclassify = useMutation({
    mutationFn: () => ticketsApi.reclassify(ticketId),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['ticket', ticketId] });
    },
    onError: (cause) => {
      setError(userMessage(cause, 'Could not start the reclassification.'));
    },
  });

  const [suggestionError, setSuggestionError] = useState<string | null>(null);

  const generateSuggestion = useMutation({
    mutationFn: () => suggestionsApi.generate(ticketId),
    onSuccess: async () => {
      setSuggestionError(null);
      await queryClient.invalidateQueries({ queryKey: ['suggestions', ticketId] });
    },
    onError: (cause) => {
      setSuggestionError(userMessage(cause, 'Could not draft a reply.'));
    },
  });

  const sendSuggestion = useMutation({
    mutationFn: ({ suggestionId, body }: { suggestionId: string; body: string }) =>
      suggestionsApi.send(suggestionId, { body }),
    onSuccess: async () => {
      setSuggestionError(null);
      await queryClient.invalidateQueries({ queryKey: ['suggestions', ticketId] });
      await queryClient.invalidateQueries({ queryKey: ['ticket', ticketId] });
    },
    onError: (cause) => {
      setSuggestionError(userMessage(cause, 'Could not send the reply.'));
    },
  });

  const saveSuggestion = useMutation({
    mutationFn: ({ suggestionId, body }: { suggestionId: string; body: string }) =>
      suggestionsApi.edit(suggestionId, { body }),
    onSuccess: async () => {
      setSuggestionError(null);
      await queryClient.invalidateQueries({ queryKey: ['suggestions', ticketId] });
    },
    onError: (cause) => {
      setSuggestionError(userMessage(cause, 'Could not save the draft.'));
    },
  });

  const discardSuggestion = useMutation({
    mutationFn: (suggestionId: string) => suggestionsApi.discard(suggestionId),
    onSuccess: async () => {
      setSuggestionError(null);
      await queryClient.invalidateQueries({ queryKey: ['suggestions', ticketId] });
    },
    onError: (cause) => {
      setSuggestionError(userMessage(cause, 'Could not discard the draft.'));
    },
  });

  if (ticket.isPending) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    );
  }

  // A failed background refresh keeps the loaded ticket, and any half-written reply, on screen.
  if (!ticket.data) {
    const missing = ticket.error instanceof ApiError && ticket.error.status === 404;

    return (
      <div className="flex flex-col gap-4">
        <ErrorAlert
          message={
            missing
              ? 'This ticket does not exist.'
              : `Could not load this ticket. ${userMessage(ticket.error, '')}`
          }
          onRetry={missing ? undefined : () => void ticket.refetch()}
          retrying={ticket.isFetching}
        />
        <Link to="/tickets" className="text-sm underline-offset-4 hover:underline">
          Back to tickets
        </Link>
      </div>
    );
  }

  const data = ticket.data.ticket;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-2">
          <Link
            to="/tickets"
            className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            <ArrowLeft className="size-3.5" />
            Back to tickets
          </Link>
          <h2 className="text-2xl font-semibold tracking-tight break-words">{data.subject}</h2>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Mail className="size-3.5" />
            {data.studentName ?? data.studentEmail}
          </p>
        </div>
        <Badge
          variant={
            data.status === 'Open'
              ? 'warning'
              : data.status === 'Resolved'
                ? 'success'
                : 'secondary'
          }
          className="px-3 py-1 text-sm"
        >
          {data.status}
        </Badge>
      </div>

      {ticket.isError ? (
        <ErrorAlert
          message={`Could not refresh this ticket. ${userMessage(ticket.error, '')}`}
          onRetry={() => void ticket.refetch()}
          retrying={ticket.isFetching}
        />
      ) : null}

      {error ? <ErrorAlert message={error} /> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Conversation</CardTitle>
              <CardDescription>
                {data.messages.length} message{data.messages.length === 1 ? '' : 's'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.messages.length === 0 ? (
                <p className="text-sm text-muted-foreground">No messages yet.</p>
              ) : (
                <ul className="flex flex-col gap-3">
                  {data.messages.map((message) => (
                    <li
                      key={message.id}
                      className={`flex flex-col gap-1.5 rounded-lg border p-3.5 ${
                        message.direction === 'inbound'
                          ? 'border-border bg-muted/50'
                          : 'border-primary/25 bg-primary/5'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <span
                          className={`font-semibold ${
                            message.direction === 'inbound' ? '' : 'text-primary'
                          }`}
                        >
                          {message.direction === 'inbound' ? 'Student' : 'Agent'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(message.createdAt).toLocaleString()}</span>
                      </div>
                      <p className="text-sm break-words whitespace-pre-wrap">{message.body}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Reply</CardTitle>
              <CardDescription>
                The reply is emailed to {data.studentEmail} and added to the conversation.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                className="flex flex-col gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (replyBody.trim().length === 0) return;
                  reply.mutate({
                    body: replyBody.trim(),
                    status: data.status === 'Resolved' ? 'Open' : undefined,
                  });
                }}
              >
                <div className="flex flex-col gap-2">
                  <Label htmlFor="reply-body">Message</Label>
                  <Textarea
                    id="reply-body"
                    value={replyBody}
                    placeholder="Write your reply…"
                    className="min-h-32"
                    onChange={(event) => {
                      setReplyBody(event.target.value);
                      setReplySent(false);
                    }}
                  />
                </div>

                {replyError ? <ErrorAlert message={replyError} /> : null}

                {replySent ? (
                  <p
                    className="inline-flex w-fit items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300"
                    role="status"
                  >
                    <Check className="size-4" />
                    Reply queued for sending.
                  </p>
                ) : null}

                <div>
                  <Button type="submit" disabled={reply.isPending || replyBody.trim().length === 0}>
                    <Send className="size-4" />
                    {reply.isPending ? 'Sending…' : 'Send reply'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Manage</CardTitle>
              <CardDescription>
                Change how this ticket is classified and who owns it.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="detail-status">Status</Label>
                  <NativeSelect
                    id="detail-status"
                    value={data.status}
                    onChange={(event) =>
                      update.mutate({ status: event.target.value as TicketStatus })
                    }
                  >
                    {TICKET_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="detail-category">Category</Label>
                  <NativeSelect
                    id="detail-category"
                    value={data.assignedCategory ?? ''}
                    onChange={(event) =>
                      update.mutate({ category: event.target.value as TicketCategory })
                    }
                  >
                    <option value="">Not set</option>
                    {TICKET_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="flex flex-col gap-2">
                  <Label htmlFor="detail-assignee">Assigned to</Label>
                  <NativeSelect
                    id="detail-assignee"
                    value={data.assignedToId ?? ''}
                    onChange={(event) =>
                      update.mutate({
                        assignedToId: event.target.value === '' ? null : event.target.value,
                      })
                    }
                  >
                    <option value="">Unassigned</option>
                    {data.assignedToId ? (
                      <option value={data.assignedToId}>{data.assignedToName ?? 'Assigned'}</option>
                    ) : null}
                  </NativeSelect>
                </div>

                {update.isPending ? (
                  <span className="text-xs text-muted-foreground">Saving…</span>
                ) : null}
              </div>

              <AiPanel
                aiCategory={data.aiCategory}
                aiSummary={data.aiSummary}
                categoryStatus={data.categoryStatus}
                summaryStatus={data.summaryStatus}
                onReclassify={() => reclassify.mutate()}
                reclassifying={reclassify.isPending}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Suggested reply</CardTitle>
              <CardDescription>
                Drafted from the knowledge base. Nothing is sent until you send it.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {suggestions.isError && !suggestions.data ? (
                <ErrorAlert
                  message={`Could not load suggested replies. ${userMessage(suggestions.error, '')}`}
                  onRetry={() => void suggestions.refetch()}
                  retrying={suggestions.isFetching}
                />
              ) : (
                <SuggestionPanel
                  suggestions={suggestions.data?.suggestions ?? []}
                  generating={generateSuggestion.isPending}
                  sending={sendSuggestion.isPending}
                  saving={saveSuggestion.isPending}
                  onGenerate={() => generateSuggestion.mutate()}
                  onSave={(suggestionId, body) => saveSuggestion.mutate({ suggestionId, body })}
                  onSend={(suggestionId, body) => sendSuggestion.mutate({ suggestionId, body })}
                  onDiscard={(suggestionId) => discardSuggestion.mutate(suggestionId)}
                  error={suggestionError}
                />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
