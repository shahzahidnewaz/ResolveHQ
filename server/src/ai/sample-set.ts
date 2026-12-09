import { z } from 'zod/v4';
import { TicketCategory } from '../generated/prisma/enums.ts';

export const SAMPLE_CATEGORIES = Object.values(TicketCategory) as [string, ...string[]];

export const SampleEntrySchema = z.object({
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20_000),
  expectedCategory: z.enum(SAMPLE_CATEGORIES),
  expectedAnswerable: z.boolean(),
  referenceAnswer: z.string().trim().min(1).max(20_000).optional(),
});

export type SampleEntry = z.infer<typeof SampleEntrySchema>;

export type SampleParseFailure = {
  line: number;
  reason: string;
};

export type SampleParseResult =
  | { ok: true; entries: SampleEntry[] }
  | { ok: false; failures: SampleParseFailure[] };

export function parseSampleSet(content: string): SampleParseResult {
  const entries: SampleEntry[] = [];
  const failures: SampleParseFailure[] = [];

  const lines = content.split('\n');

  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (line === '') continue;

    const lineNumber = index + 1;

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(line);
    } catch {
      failures.push({ line: lineNumber, reason: 'the line is not valid JSON' });
      continue;
    }

    const parsed = SampleEntrySchema.safeParse(parsedJson);
    if (!parsed.success) {
      const reason = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; ');
      failures.push({ line: lineNumber, reason });
      continue;
    }

    entries.push(parsed.data);
  }

  if (failures.length > 0) {
    return { ok: false, failures };
  }

  return { ok: true, entries };
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'but',
  'by',
  'can',
  'do',
  'for',
  'from',
  'has',
  'have',
  'i',
  'if',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'please',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'this',
  'to',
  'was',
  'we',
  'were',
  'will',
  'with',
  'you',
  'your',
]);

export function tokenise(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token !== '' && !STOP_WORDS.has(token));
}

export function tokenOverlap(candidate: string, reference: string): number {
  const candidateTokens = tokenise(candidate);
  const referenceTokens = tokenise(reference);

  if (candidateTokens.length === 0 || referenceTokens.length === 0) {
    return 0;
  }

  const referenceCounts = new Map<string, number>();
  for (const token of referenceTokens) {
    referenceCounts.set(token, (referenceCounts.get(token) ?? 0) + 1);
  }

  let shared = 0;
  const candidateCounts = new Map<string, number>();
  for (const token of candidateTokens) {
    candidateCounts.set(token, (candidateCounts.get(token) ?? 0) + 1);
  }

  for (const [token, count] of candidateCounts) {
    const available = referenceCounts.get(token) ?? 0;
    shared += Math.min(count, available);
  }

  const precision = shared / candidateTokens.length;
  const recall = shared / referenceTokens.length;

  if (precision + recall === 0) return 0;

  return (2 * precision * recall) / (precision + recall);
}

export function isCosmeticEdit(candidate: string, reference: string): boolean {
  return tokenOverlap(candidate, reference) >= 0.8;
}
