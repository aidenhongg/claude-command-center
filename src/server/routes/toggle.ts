/**
 * POST /api/toggle — apply/remove a real Claude Code disable mechanism for one
 * project by editing `<P>/.claude/settings.local.json` through the existing
 * write pipeline (fresh read → JSON edit → backup → atomic, JSON-validated).
 * Enable removes the CommandHub-written entry; a disable owned by any other
 * settings file → 409 LOCKED naming it. Modules without a mechanism → 422
 * NO_MECHANISM. A malformed local file is never modified ("fixed") — 422.
 */
import { Hono } from 'hono';
import { ToggleBodySchema } from '../../shared/schema.js';
import { AppError } from '../../shared/errors.js';
import { parseJsonBody } from '../middleware/validate.js';
import { safeReadText } from '../harness/parsers/read.js';
import { projectLocalSettingsFile } from '../harness/paths.js';
import {
  mechanismFor,
  readStackFromDisk,
  findCause,
  applyDisable,
  removeDisable,
} from '../harness/passes/disabled.js';
import { writeFile } from '../fileio/write.js';
import { fileDeps, statusForWriteReason } from './file.js';
import { DiagnosticCode } from '../diagnostics/diagnostic.js';
import type { ServerContext } from '../context.js';

export function toggleRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  app.post('/toggle', async (c) => {
    const body = await parseJsonBody(c, ToggleBodySchema);

    const mechanism = mechanismFor(body.module);
    if (!mechanism) {
      throw new AppError(
        'NO_MECHANISM',
        422,
        `Claude Code has no per-project disable mechanism for '${body.module}'.`,
      );
    }
    const projectPath = ctx.roots.projects.find(
      (p) => p.toLowerCase() === body.projectPath.toLowerCase(),
    );
    if (!projectPath) throw new AppError('UNKNOWN_PROJECT', 422, 'Unknown project path.');

    const stack = await readStackFromDisk(ctx.roots, projectPath, safeReadText);
    const cause = findCause(stack, mechanism, body.name);
    const localPath = projectLocalSettingsFile(projectPath);

    if (body.disabled) {
      if (cause?.disabled) return c.json({ ok: true }); // already disabled
    } else {
      if (!cause?.disabled) return c.json({ ok: true }); // already enabled
      if (!cause.entry.isProjectLocal) {
        ctx.logger.warn(DiagnosticCode.TOGGLE_LOCKED, 'toggle locked by another settings file', {
          path: cause.entry.path,
          detail: { module: body.module, name: body.name },
        });
        throw new AppError(
          'LOCKED',
          409,
          `Disabled by ${cause.entry.path} — edit that file to re-enable.`,
        );
      }
    }

    // Fresh read of the one file toggles ever write; never modify malformed JSON.
    const current = await safeReadText(localPath);
    let json: Record<string, unknown> = {};
    let expectedMtime = 0;
    if (current.ok) {
      expectedMtime = current.mtime;
      try {
        json = JSON.parse(current.text) as Record<string, unknown>;
      } catch {
        throw new AppError(
          'INVALID_JSON',
          422,
          `${localPath} is not valid JSON — fix it before toggling.`,
        );
      }
    }
    if (body.disabled) applyDisable(json, mechanism, body.name);
    else removeDisable(json, mechanism, body.name);

    const result = await writeFile(
      localPath,
      JSON.stringify(json, null, 2) + '\n',
      expectedMtime,
      false,
      fileDeps(ctx),
    );
    if (!result.ok) {
      throw new AppError(
        result.reason.toUpperCase().replace(/-/g, '_'),
        statusForWriteReason(result.reason),
        result.message,
        result.detail,
      );
    }
    return c.json({ ok: true });
  });
  return app;
}
