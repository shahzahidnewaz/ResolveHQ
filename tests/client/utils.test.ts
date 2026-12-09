import { describe, expect, it } from 'vitest';
import { cn } from '../../client/src/lib/utils.ts';

describe('cn', () => {
  it('joins class names', () => {
    expect(cn('text-sm', 'font-medium')).toBe('text-sm font-medium');
  });

  it('lets a later Tailwind utility win over an earlier conflicting one', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });

  it('ignores falsy values', () => {
    expect(cn('text-sm', false, undefined, null, '')).toBe('text-sm');
  });
});
