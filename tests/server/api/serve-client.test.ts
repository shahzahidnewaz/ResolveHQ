import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { serveClient } from '../../../server/src/http/middleware/serve-client.ts';
import express from 'express';

let distPath = '';
let app: express.Express;

beforeAll(async () => {
  distPath = await mkdtemp(path.join(tmpdir(), 'resolvehq-client-'));
  await mkdir(path.join(distPath, 'assets'));
  await writeFile(path.join(distPath, 'index.html'), '<!doctype html><title>ResolveHQ</title>');
  await writeFile(path.join(distPath, 'assets', 'app.js'), 'console.log("app");');

  app = express();
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use(serveClient(distPath));
  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'No such route' } });
  });
});

afterAll(async () => {
  await rm(distPath, { recursive: true, force: true });
});

describe('serving the built client', () => {
  it('serves the index page at the root', async () => {
    const response = await request(app).get('/');

    expect(response.status).toBe(200);
    expect(response.text).toContain('ResolveHQ');
  });

  it('falls back to the index page for a client-side route', async () => {
    const response = await request(app).get('/tickets/abc-123');

    expect(response.status).toBe(200);
    expect(response.text).toContain('ResolveHQ');
  });

  it('serves a built asset', async () => {
    const response = await request(app).get('/assets/app.js');

    expect(response.status).toBe(200);
    expect(response.text).toContain('app');
  });

  it('leaves the API to its own routes', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
  });

  it('does not turn an unknown API path into the index page', async () => {
    const response = await request(app).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('does not serve the index page for a non-GET request to an unknown API path', async () => {
    const response = await request(app).post('/api/does-not-exist');

    expect(response.status).toBe(404);
  });
});

describe('serving a client that was never built', () => {
  it('passes the request on instead of failing', async () => {
    const missing = express();
    missing.use(serveClient(path.join(distPath, 'not-built')));
    missing.use((_req, res) => {
      res.status(404).json({ error: { code: 'not_found', message: 'No such route' } });
    });

    const response = await request(missing).get('/');

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });
});
