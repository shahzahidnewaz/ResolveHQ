import { RefreshCw, Sparkles } from 'lucide-react';
import { Badge } from './ui/badge.tsx';
import { Button } from './ui/button.tsx';
import { Label } from './ui/label.tsx';
import { Separator } from './ui/separator.tsx';
import type { AiStatus, TicketCategory } from '../lib/api.ts';

type AiPanelProps = {
  aiCategory: TicketCategory | null;
  aiSummary: string | null;
  categoryStatus: AiStatus;
  summaryStatus: AiStatus;
  onReclassify: () => void;
  reclassifying: boolean;
};

function statusBadge(status: AiStatus) {
  if (status === 'complete') {
    return <Badge variant="success">Complete</Badge>;
  }

  if (status === 'failed') {
    return <Badge variant="destructive">Failed</Badge>;
  }

  return <Badge variant="warning">Pending</Badge>;
}

function statusMessage(status: AiStatus, label: string) {
  if (status === 'failed') {
    return `The ${label} job ran and failed. Reclassify to try again.`;
  }

  if (status === 'pending') {
    return `The ${label} job has not finished yet.`;
  }

  return null;
}

export function AiPanel({
  aiCategory,
  aiSummary,
  categoryStatus,
  summaryStatus,
  onReclassify,
  reclassifying,
}: AiPanelProps) {
  const categoryMessage = statusMessage(categoryStatus, 'category');
  const summaryMessage = statusMessage(summaryStatus, 'summary');

  return (
    <div className="mt-6 flex flex-col gap-5">
      <Separator />

      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-muted-foreground" />
        <span className="text-sm font-semibold">AI analysis</span>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <Label>AI category</Label>
          <div className="flex items-center gap-2">
            {statusBadge(categoryStatus)}
            {aiCategory ? (
              <span className="text-sm font-medium" data-testid="ai-category">
                {aiCategory}
              </span>
            ) : null}
          </div>
        </div>
        {categoryMessage ? (
          <p className="text-sm text-muted-foreground" data-testid="ai-category-message">
            {categoryMessage}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <Label>AI summary</Label>
          {statusBadge(summaryStatus)}
        </div>
        {summaryMessage ? (
          <p className="text-sm text-muted-foreground" data-testid="ai-summary-message">
            {summaryMessage}
          </p>
        ) : null}
        {summaryStatus === 'complete' && aiSummary ? (
          <p
            className="rounded-lg border border-border bg-muted/40 p-3 text-sm"
            data-testid="ai-summary"
          >
            {aiSummary}
          </p>
        ) : null}
      </div>

      <div>
        <Button type="button" variant="outline" onClick={onReclassify} disabled={reclassifying}>
          <RefreshCw className={reclassifying ? 'size-4 animate-spin' : 'size-4'} />
          {reclassifying ? 'Reclassifying…' : 'Reclassify'}
        </Button>
      </div>
    </div>
  );
}
