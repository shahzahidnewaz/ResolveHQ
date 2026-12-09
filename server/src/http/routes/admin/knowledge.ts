import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../../db/prisma.ts';
import { requireAuth, requireRole } from '../../../auth/middleware.ts';
import { AppError } from '../../errors.ts';

export const adminKnowledgeRouter: Router = Router();

adminKnowledgeRouter.use(requireAuth, requireRole('admin'));

const listQuerySchema = z.object({
  search: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().positive().max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

const createBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'The slug must be lowercase words separated by hyphens'),
  content: z.string().trim().min(1).max(50_000),
});

const updateBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    slug: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'The slug must be lowercase words separated by hyphens')
      .optional(),
    content: z.string().trim().min(1).max(50_000).optional(),
  })
  .refine(
    (body) => body.title !== undefined || body.slug !== undefined || body.content !== undefined,
    {
      message: 'Provide a title, a slug or content to update',
    },
  );

const articleIdSchema = z.object({ articleId: z.string().trim().min(1) });

export type KnowledgeArticle = {
  id: string;
  title: string;
  slug: string;
  content: string;
  createdAt: string;
  updatedAt: string;
};

function toArticle(article: {
  id: string;
  title: string;
  slug: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}): KnowledgeArticle {
  return {
    id: article.id,
    title: article.title,
    slug: article.slug,
    content: article.content,
    createdAt: article.createdAt.toISOString(),
    updatedAt: article.updatedAt.toISOString(),
  };
}

adminKnowledgeRouter.get('/articles', async (req, res, next) => {
  try {
    const query = listQuerySchema.parse(req.query);

    const where = query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: 'insensitive' as const } },
            { content: { contains: query.search, mode: 'insensitive' as const } },
          ],
        }
      : {};

    const [articles, total] = await Promise.all([
      prisma.knowledgeArticle.findMany({
        where,
        orderBy: { title: 'asc' },
        skip: query.offset,
        take: query.limit,
      }),
      prisma.knowledgeArticle.count({ where }),
    ]);

    res.json({
      articles: articles.map(toArticle),
      total,
      limit: query.limit,
      offset: query.offset,
    });
  } catch (error) {
    next(error);
  }
});

adminKnowledgeRouter.get('/articles/:articleId', async (req, res, next) => {
  try {
    const { articleId } = articleIdSchema.parse(req.params);

    const article = await prisma.knowledgeArticle.findUnique({ where: { id: articleId } });

    if (!article) {
      throw AppError.notFound(`Article ${articleId} does not exist`);
    }

    res.json({ article: toArticle(article) });
  } catch (error) {
    next(error);
  }
});

adminKnowledgeRouter.post('/articles', async (req, res, next) => {
  try {
    const body = createBodySchema.parse(req.body);

    const existing = await prisma.knowledgeArticle.findUnique({ where: { slug: body.slug } });
    if (existing) {
      throw AppError.conflict(`An article with the slug ${body.slug} already exists`);
    }

    const created = await prisma.knowledgeArticle.create({
      data: {
        title: body.title,
        slug: body.slug,
        content: body.content,
      },
    });

    res.status(201).json({ article: toArticle(created) });
  } catch (error) {
    next(error);
  }
});

adminKnowledgeRouter.patch('/articles/:articleId', async (req, res, next) => {
  try {
    const { articleId } = articleIdSchema.parse(req.params);
    const body = updateBodySchema.parse(req.body);

    const existing = await prisma.knowledgeArticle.findUnique({ where: { id: articleId } });
    if (!existing) {
      throw AppError.notFound(`Article ${articleId} does not exist`);
    }

    if (body.slug !== undefined && body.slug !== existing.slug) {
      const clash = await prisma.knowledgeArticle.findUnique({ where: { slug: body.slug } });
      if (clash) {
        throw AppError.conflict(`An article with the slug ${body.slug} already exists`);
      }
    }

    const updated = await prisma.knowledgeArticle.update({
      where: { id: articleId },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.slug !== undefined ? { slug: body.slug } : {}),
        ...(body.content !== undefined ? { content: body.content } : {}),
      },
    });

    res.json({ article: toArticle(updated) });
  } catch (error) {
    next(error);
  }
});

adminKnowledgeRouter.delete('/articles/:articleId', async (req, res, next) => {
  try {
    const { articleId } = articleIdSchema.parse(req.params);

    const existing = await prisma.knowledgeArticle.findUnique({ where: { id: articleId } });
    if (!existing) {
      throw AppError.notFound(`Article ${articleId} does not exist`);
    }

    await prisma.knowledgeArticle.delete({ where: { id: articleId } });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});
