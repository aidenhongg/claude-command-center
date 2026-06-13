/**
 * DELETE /api/projects — forget projects from Claude Code's known-projects
 * list: surgically delete the matching `projects` keys of ~/.claude.json
 * (timestamped backup, atomic re-write; every other key — OAuth, MCP, … —
 * passes through untouched). The project directory and its
 * ~/.claude/projects/<encoded> state dir are never touched. This is
 * deliberately the ONLY write path for ~/.claude.json (D6): the file stays out
 * of the general write allowlist, so the fileio primitives are used directly,
 * not writeFile(). All-or-nothing: any unknown requested path → 422, nothing
 * written; malformed JSON is never modified (same rule as toggles).
 */
import { Hono } from 'hono';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { ProjectsDeleteSchema } from '../../shared/schema.js';
import { AppError } from '../../shared/errors.js';
import { parseJsonBody } from '../middleware/validate.js';
import { stateProjects } from '../harness/paths.js';
import { backupPath } from '../fileio/backup.js';
import { writeAtomic } from '../fileio/atomic.js';
import { DiagnosticCode } from '../diagnostics/diagnostic.js';
import type { ServerContext } from '../context.js';

export function projectsRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  app.delete('/projects', async (c) => {
    const body = await parseJsonBody(c, ProjectsDeleteSchema);

    // 1. Every requested path must be a known project (case-insensitive, like
    //    toggles). The home-as-project key is as forgettable as any other.
    const requested = body.paths.map((raw) => {
      const known = stateProjects(ctx.roots).find((p) => p.toLowerCase() === raw.toLowerCase());
      if (!known) throw new AppError('UNKNOWN_PROJECT', 422, `Unknown project: ${raw}`);
      return known;
    });

    // 2. Fresh read of ~/.claude.json.
    const claudeJson = ctx.roots.claudeJson;
    let text: string;
    try {
      text = await readFile(claudeJson, 'utf8');
    } catch {
      throw new AppError('NOT_FOUND', 404, '~/.claude.json not found.');
    }
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      ctx.logger.warn(DiagnosticCode.INVALID_JSON, 'refusing to modify malformed ~/.claude.json', {
        path: claudeJson,
      });
      throw new AppError('INVALID_JSON', 422, '~/.claude.json is not valid JSON — fix it first.');
    }
    const projects = json['projects'];
    if (typeof projects !== 'object' || projects === null || Array.isArray(projects)) {
      ctx.logger.warn(DiagnosticCode.TYPE_MISMATCH, "'projects' is not an object", {
        path: claudeJson,
        detail: { expected: 'object', got: Array.isArray(projects) ? 'array' : typeof projects },
      });
      throw new AppError('TYPE_MISMATCH', 422, "~/.claude.json 'projects' is not an object.");
    }

    // 3. Delete every key matching a requested path.
    const map = projects as Record<string, unknown>;
    const removed: string[] = [];
    for (const project of requested) {
      const keys = Object.keys(map).filter(
        (k) => resolve(k).toLowerCase() === project.toLowerCase(),
      );
      if (keys.length === 0) {
        // e.g. only ever cwd-merged — known to the scan, absent from the file.
        ctx.logger.info(
          DiagnosticCode.PROJECT_FORGOTTEN,
          'project has no ~/.claude.json entry — nothing to remove',
          { path: project },
        );
        continue;
      }
      for (const key of keys) delete map[key];
      removed.push(project);
      ctx.logger.info(
        DiagnosticCode.PROJECT_FORGOTTEN,
        'forgotten (backup of ~/.claude.json kept)',
        {
          path: project,
        },
      );
    }

    // 4. One backup + one atomic write (only when something actually changed).
    if (removed.length > 0) {
      await backupPath(claudeJson, ctx.appDir.backups);
      await writeAtomic(claudeJson, JSON.stringify(json, null, 2) + '\n');
      // 5. Deterministic even under --no-watch (the watcher would also catch it).
      ctx.refreshRoots();
    }

    return c.json({ ok: true, removed });
  });
  return app;
}
