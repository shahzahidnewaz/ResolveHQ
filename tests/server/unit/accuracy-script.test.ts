import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { REPO_ROOT, SERVER_ROOT } from '../../../server/scripts/load-env.ts';

describe('the accuracy script paths', () => {
  it('anchors the server root to the server package', () => {
    expect(SERVER_ROOT.endsWith('server')).toBe(true);
    expect(path.basename(SERVER_ROOT)).toBe('server');
  });

  it('anchors the repository root above the server package', () => {
    expect(path.basename(REPO_ROOT)).not.toBe('server');
    expect(path.resolve(REPO_ROOT, 'server')).toBe(SERVER_ROOT);
  });

  it('puts the fixtures directory at the repository root', () => {
    expect(path.dirname(REPO_ROOT)).not.toBe(REPO_ROOT);
    expect(path.join(REPO_ROOT, 'fixtures')).toBe(path.join(path.dirname(SERVER_ROOT), 'fixtures'));
  });
});
