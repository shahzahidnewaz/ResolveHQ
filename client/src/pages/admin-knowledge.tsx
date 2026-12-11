import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Check, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { knowledgeApi, type KnowledgeArticle } from '../lib/api.ts';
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
import { Skeleton } from '../components/ui/skeleton.tsx';
import { Textarea } from '../components/ui/textarea.tsx';
import { PageHeader } from '../components/page-header.tsx';
import { ErrorAlert } from '../components/error-alert.tsx';
import { userMessage } from '../lib/errors.ts';

export function AdminKnowledgePage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<KnowledgeArticle | null>(null);
  const [creating, setCreating] = useState(false);

  const articles = useQuery({
    queryKey: ['admin', 'articles', search],
    queryFn: () => knowledgeApi.list(search ? { search } : { limit: 100 }),
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'articles'] });
  };

  const createArticle = useMutation({
    mutationFn: knowledgeApi.create,
    onSuccess: async () => {
      setCreating(false);
      setNotice('Article created.');
      setError(null);
      await invalidate();
    },
    onError: (cause) => {
      setNotice(null);
      setError(userMessage(cause, 'Could not create the article.'));
    },
  });

  const updateArticle = useMutation({
    mutationFn: ({
      articleId,
      ...body
    }: { articleId: string } & { title?: string; slug?: string; content?: string }) =>
      knowledgeApi.update(articleId, body),
    onSuccess: async () => {
      setEditing(null);
      setNotice('Article updated.');
      setError(null);
      await invalidate();
    },
    onError: (cause) => {
      setNotice(null);
      setError(userMessage(cause, 'Could not update the article.'));
    },
  });

  const deleteArticle = useMutation({
    mutationFn: knowledgeApi.remove,
    onSuccess: async () => {
      setEditing(null);
      setNotice('Article deleted.');
      setError(null);
      await invalidate();
    },
    onError: (cause) => {
      setNotice(null);
      setError(userMessage(cause, 'Could not delete the article.'));
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Knowledge base"
        description="These articles are the only source a suggested reply can draw on."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" />
            New article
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
      {error ? <ErrorAlert message={error} /> : null}

      {creating ? (
        <Card className="border-primary/30">
          <CardHeader>
            <CardTitle>New article</CardTitle>
            <CardDescription>
              The slug is how the article is referred to, so keep it short and stable.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ArticleForm
              pending={createArticle.isPending}
              onCancel={() => setCreating(false)}
              onSubmit={(values) => createArticle.mutate(values)}
            />
          </CardContent>
        </Card>
      ) : null}

      {editing ? (
        <Card className="border-primary/30">
          <CardHeader>
            <CardTitle>Edit article</CardTitle>
            <CardDescription>{editing.title}</CardDescription>
          </CardHeader>
          <CardContent>
            <ArticleForm
              pending={updateArticle.isPending}
              initial={editing}
              onCancel={() => setEditing(null)}
              onSubmit={(values) => updateArticle.mutate({ articleId: editing.id, ...values })}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1">
              <CardTitle>Articles</CardTitle>
              <CardDescription>
                {articles.data
                  ? `${articles.data.total} article(s)`
                  : articles.isError
                    ? null
                    : 'Loading…'}
              </CardDescription>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by title or content"
                aria-label="Search articles"
                className="w-full pl-8"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {articles.isPending ? (
            <div className="flex flex-col gap-3">
              {[0, 1, 2].map((key) => (
                <Skeleton key={key} className="h-16 w-full rounded-lg" />
              ))}
            </div>
          ) : null}
          {articles.isError ? (
            <ErrorAlert
              message={`Could not load articles. ${userMessage(articles.error, '')}`}
              onRetry={() => void articles.refetch()}
              retrying={articles.isFetching}
            />
          ) : null}
          {articles.data && articles.data.articles.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-muted">
                <BookOpen className="size-6 text-muted-foreground" />
              </span>
              <p className="text-sm text-muted-foreground">No articles match this search.</p>
            </div>
          ) : null}
          {articles.data && articles.data.articles.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border">
              {articles.data.articles.map((article) => (
                <li
                  key={article.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-4"
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="font-medium">{article.title}</p>
                    <p className="truncate text-xs text-muted-foreground">{article.slug}</p>
                    <p className="max-w-2xl truncate text-sm text-muted-foreground">
                      {article.content}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => setEditing(article)}>
                      <Pencil className="size-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => deleteArticle.mutate(article.id)}
                    >
                      <Trash2 className="size-3.5" />
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function ArticleForm({
  initial,
  pending,
  onSubmit,
  onCancel,
}: {
  initial?: KnowledgeArticle;
  pending: boolean;
  onSubmit: (values: { title: string; slug: string; content: string }) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [slug, setSlug] = useState(initial?.slug ?? '');
  const [content, setContent] = useState(initial?.content ?? '');

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim().length === 0 || slug.trim().length === 0 || content.trim().length === 0) {
      return;
    }
    onSubmit({ title: title.trim(), slug: slug.trim(), content: content.trim() });
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="article-title">Title</Label>
          <Input
            id="article-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Resetting your course password"
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="article-slug">Slug</Label>
          <Input
            id="article-slug"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            placeholder="resetting-your-course-password"
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="article-content">Content</Label>
        <Textarea
          id="article-content"
          value={content}
          onChange={(event) => setContent(event.target.value)}
          className="min-h-48"
          rows={12}
        />
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save article'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
