import { useEffect, useState } from 'react';
import { BookOpen, Send, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import { Badge } from './ui/badge.tsx';
import { Button } from './ui/button.tsx';
import { Label } from './ui/label.tsx';
import { Textarea } from './ui/textarea.tsx';
import type { KnowledgeArticle, ReplySuggestion } from '../lib/api.ts';

type SuggestionPanelProps = {
  suggestions: ReplySuggestion[];
  articles: KnowledgeArticle[];
  generating: boolean;
  sending: boolean;
  saving: boolean;
  onGenerate: () => void;
  onSave: (suggestionId: string, body: string) => void;
  onSend: (suggestionId: string, body: string) => void;
  onDiscard: (suggestionId: string) => void;
  error: string | null;
};

export function SuggestionPanel({
  suggestions,
  articles,
  generating,
  sending,
  saving,
  onGenerate,
  onSave,
  onSend,
  onDiscard,
  error,
}: SuggestionPanelProps) {
  const latest = suggestions[0];
  const [draft, setDraft] = useState('');

  useEffect(() => {
    setDraft(latest ? latest.body : '');
  }, [latest?.id, latest?.body]);

  const citedTitles = latest
    ? latest.citedArticleIds
        .map((id) => articles.find((article) => article.id === id)?.title)
        .filter((title): title is string => typeof title === 'string')
    : [];

  const locked = latest?.status === 'sent' || latest?.status === 'discarded';
  const changed = Boolean(latest) && draft.trim() !== latest?.body.trim();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" onClick={onGenerate} disabled={generating}>
          {generating ? (
            <>
              <WandSparkles className="size-4 animate-pulse" />
              Drafting…
            </>
          ) : latest ? (
            <>
              <WandSparkles className="size-4" />
              Regenerate draft
            </>
          ) : (
            <>
              <WandSparkles className="size-4" />
              Draft a reply
            </>
          )}
        </Button>

        {latest ? (
          <Badge
            variant={
              latest.status === 'sent'
                ? 'success'
                : latest.status === 'discarded'
                  ? 'secondary'
                  : 'warning'
            }
          >
            {latest.status}
          </Badge>
        ) : null}
      </div>

      {error ? (
        <div
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          {error}
        </div>
      ) : null}

      {latest ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor="suggestion-body">Suggested reply</Label>
            {latest.answerable ? (
              <Badge variant="success">Answered from the knowledge base</Badge>
            ) : (
              <Badge variant="warning" data-testid="suggestion-unanswered">
                Not answered from the knowledge base
              </Badge>
            )}
          </div>

          <Textarea
            id="suggestion-body"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="min-h-48"
            rows={8}
            readOnly={locked}
          />

          {citedTitles.length > 0 ? (
            <div className="flex flex-col gap-2">
              <Label className="flex items-center gap-1.5">
                <BookOpen className="size-3.5" />
                Cited articles
              </Label>
              <ul className="flex flex-col gap-1" data-testid="cited-articles">
                {citedTitles.map((title) => (
                  <li key={title} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Sparkles className="size-3 shrink-0" />
                    {title}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => onSend(latest.id, draft)}
              disabled={sending || locked || draft.trim().length === 0}
            >
              <Send className="size-4" />
              {sending ? 'Sending…' : 'Send this reply'}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => onSave(latest.id, draft)}
              disabled={saving || locked || !changed}
            >
              {saving ? 'Saving…' : 'Save changes'}
            </Button>

            <Button
              type="button"
              variant="ghost"
              onClick={() => onDiscard(latest.id)}
              disabled={locked}
            >
              <Trash2 className="size-4" />
              Discard
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-muted">
            <Sparkles className="size-5 text-muted-foreground" />
          </span>
          <p className="text-sm text-muted-foreground">
            No draft yet. Generate one to see a reply grounded in the knowledge base.
          </p>
        </div>
      )}
    </div>
  );
}
