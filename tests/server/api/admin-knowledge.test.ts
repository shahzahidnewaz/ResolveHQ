import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../server/src/app.ts';
import { auth } from '../../../server/src/auth/auth.ts';
import { prisma } from '../../../server/src/db/prisma.ts';

const app = createApp();
const password = 'test-password-123';
const run = Date.now();
const adminEmail = `knowledge-admin-${run}@example.com`;
const agentEmail = `knowledge-agent-${run}@example.com`;

let adminCookie: string[] = [];
let agentCookie: string[] = [];
const articleIds: string[] = [];

async function signIn(email: string) {
  const response = await request(app)
    .post('/api/auth/sign-in/email')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password });
  expect(response.status).toBe(200);
  return response.get('Set-Cookie') ?? [];
}

async function createArticle(overrides: Record<string, unknown> = {}) {
  const created = await prisma.knowledgeArticle.create({
    data: {
      title: `Article ${run}`,
      slug: `article-${run}`,
      content: 'Some article content.',
      ...overrides,
    },
  });
  articleIds.push(created.id);
  return created;
}

beforeAll(async () => {
  await auth.api.createUser({
    body: { email: adminEmail, password, name: 'Knowledge Admin', role: 'admin' },
  });
  await auth.api.createUser({
    body: { email: agentEmail, password, name: 'Knowledge Agent', role: 'agent' },
  });

  adminCookie = await signIn(adminEmail);
  agentCookie = await signIn(agentEmail);
});

afterAll(async () => {
  await prisma.knowledgeArticle.deleteMany({ where: { id: { in: articleIds } } });
  await prisma.user.deleteMany({ where: { email: { in: [adminEmail, agentEmail] } } });
  await prisma.$disconnect();
});

describe('knowledge article API', () => {
  it('lists articles for an admin', async () => {
    await createArticle({ title: `Listed ${run}`, slug: `listed-${run}` });

    const response = await request(app).get('/api/admin/articles').set('Cookie', adminCookie);

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.articles)).toBe(true);
    expect(response.body.total).toBeGreaterThanOrEqual(1);
  });

  it('searches articles by title and content', async () => {
    await createArticle({
      title: `Searchable heading ${run}`,
      slug: `searchable-${run}`,
      content: `The needle ${run} appears in this body.`,
    });

    const byTitle = await request(app)
      .get('/api/admin/articles')
      .query({ search: `Searchable heading ${run}` })
      .set('Cookie', adminCookie);

    expect(byTitle.status).toBe(200);
    expect(byTitle.body.total).toBe(1);
    expect(byTitle.body.articles[0].title).toBe(`Searchable heading ${run}`);

    const byContent = await request(app)
      .get('/api/admin/articles')
      .query({ search: `needle ${run}` })
      .set('Cookie', adminCookie);

    expect(byContent.status).toBe(200);
    expect(byContent.body.total).toBe(1);
  });

  it('returns a single article', async () => {
    const article = await createArticle({
      title: `Single ${run}`,
      slug: `single-${run}`,
      content: 'The body of the single article.',
    });

    const response = await request(app)
      .get(`/api/admin/articles/${article.id}`)
      .set('Cookie', adminCookie);

    expect(response.status).toBe(200);
    expect(response.body.article.id).toBe(article.id);
    expect(response.body.article.content).toBe('The body of the single article.');
  });

  it('returns not found for a missing article', async () => {
    const response = await request(app)
      .get('/api/admin/articles/does-not-exist')
      .set('Cookie', adminCookie);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('creates an article', async () => {
    const response = await request(app)
      .post('/api/admin/articles')
      .set('Cookie', adminCookie)
      .send({
        title: `Created ${run}`,
        slug: `created-${run}`,
        content: 'The created article body.',
      });

    expect(response.status).toBe(201);
    expect(response.body.article.title).toBe(`Created ${run}`);
    expect(response.body.article.slug).toBe(`created-${run}`);

    articleIds.push(response.body.article.id);
  });

  it('rejects a duplicate slug', async () => {
    await createArticle({ title: `Original ${run}`, slug: `duplicate-${run}` });

    const response = await request(app)
      .post('/api/admin/articles')
      .set('Cookie', adminCookie)
      .send({
        title: `Second ${run}`,
        slug: `duplicate-${run}`,
        content: 'Another body.',
      });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('conflict');
  });

  it('rejects a slug that is not lowercase words separated by hyphens', async () => {
    const response = await request(app)
      .post('/api/admin/articles')
      .set('Cookie', adminCookie)
      .send({
        title: `Bad slug ${run}`,
        slug: 'Not A Valid Slug',
        content: 'A body.',
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('rejects an article with no title', async () => {
    const response = await request(app)
      .post('/api/admin/articles')
      .set('Cookie', adminCookie)
      .send({ slug: `no-title-${run}`, content: 'A body.' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('rejects an article with no content', async () => {
    const response = await request(app)
      .post('/api/admin/articles')
      .set('Cookie', adminCookie)
      .send({ title: `No content ${run}`, slug: `no-content-${run}` });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('updates the title and content of an article', async () => {
    const article = await createArticle({
      title: `Before ${run}`,
      slug: `before-${run}`,
      content: 'The original content.',
    });

    const response = await request(app)
      .patch(`/api/admin/articles/${article.id}`)
      .set('Cookie', adminCookie)
      .send({ title: `After ${run}`, content: 'The updated content.' });

    expect(response.status).toBe(200);
    expect(response.body.article.title).toBe(`After ${run}`);
    expect(response.body.article.content).toBe('The updated content.');
  });

  it('rejects an update that changes nothing', async () => {
    const article = await createArticle({ slug: `unchanged-${run}` });

    const response = await request(app)
      .patch(`/api/admin/articles/${article.id}`)
      .set('Cookie', adminCookie)
      .send({});

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('deletes an article', async () => {
    const article = await createArticle({ slug: `deleted-${run}` });

    const response = await request(app)
      .delete(`/api/admin/articles/${article.id}`)
      .set('Cookie', adminCookie);

    expect(response.status).toBe(204);

    const stored = await prisma.knowledgeArticle.findUnique({ where: { id: article.id } });
    expect(stored).toBeNull();
  });

  it('returns not found when deleting a missing article', async () => {
    const response = await request(app)
      .delete('/api/admin/articles/does-not-exist')
      .set('Cookie', adminCookie);

    expect(response.status).toBe(404);
  });

  it('requires a session', async () => {
    const response = await request(app).get('/api/admin/articles');

    expect(response.status).toBe(401);
  });

  it('refuses every article route to an agent', async () => {
    const list = await request(app).get('/api/admin/articles').set('Cookie', agentCookie);
    expect(list.status).toBe(403);

    const create = await request(app)
      .post('/api/admin/articles')
      .set('Cookie', agentCookie)
      .send({ title: 'Agent article', slug: `agent-${run}`, content: 'A body.' });
    expect(create.status).toBe(403);
  });
});
