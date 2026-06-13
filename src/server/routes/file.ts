/**
 * GET /api/file → FileDTO (raw content) · PUT /api/file → WriteResult ·
 * DELETE /api/file → backup + delete (a skill's SKILL.md deletes its whole
 * directory). The write result's failure reason maps to a status (409 stale,
 * 422 invalid, 403 not-allowed, 500 io-error) via AppError → error.ts.
 */
import { Hono } from 'hono';
import { FileQuerySchema, FilePutSchema } from '../../shared/schema.js';
import { AppError } from '../../shared/errors.js';
import type { WriteResult } from '../../shared/types.js';
import { parseQuery, parseJsonBody } from '../middleware/validate.js';
import { safeRead } from '../fileio/read.js';
import { writeFile, deletePath, type WriteDeps } from '../fileio/write.js';
import type { ServerContext } from '../context.js';

/** Build fileio deps from the current context. */
export function fileDeps(ctx: ServerContext): WriteDeps {
  return {
    allow: ctx.allow,
    roots: ctx.roots,
    countTokens: ctx.countTokens,
    backupsDir: ctx.appDir.backups,
    logger: ctx.logger,
  };
}

/**
 * HTTP status for a failed write's reason — shared by `PUT /file` and
 * `POST /toggle` so both map a stale/locked/invalid write the same way (no
 * `default`: a new reason is a compile error until it's mapped).
 */
export function statusForWriteReason(
  reason: Extract<WriteResult, { ok: false }>['reason'],
): number {
  switch (reason) {
    case 'stale':
      return 409;
    case 'invalid':
      return 422;
    case 'not-allowed':
      return 403;
    case 'io-error':
      return 500;
  }
}

export function fileRoutes(ctx: ServerContext): Hono {
  const app = new Hono();

  app.get('/file', async (c) => {
    const { path } = parseQuery(c, FileQuerySchema);
    return c.json(await safeRead(path, fileDeps(ctx)));
  });

  app.put('/file', async (c) => {
    const body = await parseJsonBody(c, FilePutSchema);
    const result = await writeFile(
      body.path,
      body.content,
      body.expectedMtime,
      body.allowInvalid ?? false,
      fileDeps(ctx),
    );
    if (result.ok) return c.json({ mtime: result.mtime, tokens: result.tokens });
    throw new AppError(
      result.reason.toUpperCase().replace(/-/g, '_'),
      statusForWriteReason(result.reason),
      result.message,
      result.detail,
    );
  });

  app.delete('/file', async (c) => {
    const { path } = parseQuery(c, FileQuerySchema);
    await deletePath(path, fileDeps(ctx));
    return c.json({ ok: true });
  });

  return app;
}
