import { Badge } from './ui/badge.tsx';
import { Button } from './ui/button.tsx';
import { Label } from './ui/label.tsx';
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
    <div className="mt-6 flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <Label>AI category</Label>
          <div className="flex items-center gap-2">
            {statusBadge(categoryStatus)}
            {aiCategory ? (
              <span className="text-sm" data-testid="ai-category">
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
          <p className="rounded-md border border-border p-3 text-sm" data-testid="ai-summary">
            {aiSummary}
          </p>
        ) : null}
      </div>

      <div>
        <Button type="button" variant="outline" onClick={onReclassify} disabled={reclassifying}>
          {reclassifying ? 'Reclassifying…' : 'Reclassify'}
        </Button>
      </div>
    </div>
  );
}
