/**
 * Workflows. Two real locations:
 *  - SAVED: `.claude/workflows/*.js|.mjs` (personal/projects/plugin) — `meta.kind: 'saved'`.
 *  - GENERATED: per-run scripts the Workflow tool persists under
 *    `~/.claude/projects/<encoded>/workflows/` — `meta.kind: 'generated'`,
 *    project-bound, editable (editing + relaunching run scripts is supported).
 * The `export const meta` block is extracted by STATIC string scanning — the
 * file is NEVER executed (SPEC §8.3). Extraction failure falls back to the
 * filename; only a read failure is a parse-error.
 */
import { join } from 'node:path';
import type { Flag, HarnessItem } from '../../../shared/types.js';
import { DIRS, STATE } from '../../../shared/paths-spec.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { componentConfigRoots, projectStateDir, stateProjects, type Placement } from '../paths.js';
import { walkFiles } from './read.js';
import { makeItem, parseErrorFlag, fileBaseName, type Parser, type ParseContext } from './types.js';

interface WorkflowMeta {
  name?: string;
  description?: string;
  phases?: string[];
}

/**
 * Scan window (chars) after `export const meta =` — the meta literal is small by
 * convention; a larger one degrades to a filename fallback, never an error.
 */
const META_SCAN_CHARS = 2000;

/** Best-effort static extraction of `export const meta = {...}`. Never executes. */
function extractWorkflowMeta(src: string): WorkflowMeta {
  const start = src.search(/export\s+const\s+meta\s*=/);
  if (start === -1) return {};
  const region = src.slice(start, start + META_SCAN_CHARS);
  const name = region.match(/\bname\s*:\s*['"]([^'"]+)['"]/)?.[1];
  const description = region.match(/\bdescription\s*:\s*['"]([^'"]+)['"]/)?.[1];
  const phases = [...region.matchAll(/\btitle\s*:\s*['"]([^'"]+)['"]/g)]
    .map((m) => m[1])
    .filter((x): x is string => x != null);
  return {
    ...(name != null ? { name } : {}),
    ...(description != null ? { description } : {}),
    ...(phases.length ? { phases } : {}),
  };
}

const isWorkflowFile = (n: string): boolean => n.endsWith('.js') || n.endsWith('.mjs');

async function scanDir(
  ctx: ParseContext,
  dir: string,
  placement: Placement,
  kind: 'saved' | 'generated',
): Promise<HarnessItem[]> {
  const items: HarnessItem[] = [];
  for (const file of await walkFiles(dir, isWorkflowFile)) {
    const read = await ctx.safeReadText(file);
    if (!read.ok) {
      ctx.logger.warn(DiagnosticCode.READ_ERROR, 'could not read workflow', { path: file });
      items.push(
        makeItem({
          module: 'workflow',
          name: fileBaseName(file),
          ...placement,
          filePath: file,
          tokens: null,
          alwaysLoaded: false,
          meta: { kind },
          flags: [parseErrorFlag('could not read file')] as Flag[],
        }),
      );
      continue;
    }
    const tokens = ctx.countTokens(read.text, { path: file, mtime: read.mtime });
    const meta = extractWorkflowMeta(read.text);
    items.push(
      makeItem({
        module: 'workflow',
        name: meta.name ?? fileBaseName(file),
        ...placement,
        filePath: file,
        tokens,
        alwaysLoaded: false,
        meta: { ...meta, kind },
      }),
    );
  }
  return items;
}

export const workflowsParser: Parser = {
  module: 'workflow',
  async scan(ctx) {
    const items: HarnessItem[] = [];
    for (const root of [...componentConfigRoots(ctx.roots), ...ctx.pluginRoots]) {
      items.push(...(await scanDir(ctx, join(root.dir, DIRS.workflows), root, 'saved')));
    }
    for (const projectPath of stateProjects(ctx.roots)) {
      const dir = join(projectStateDir(ctx.roots, projectPath), STATE.workflows);
      const placement: Placement = {
        authorship: 'user',
        scope: 'project',
        projectPath,
        source: 'project',
      };
      items.push(...(await scanDir(ctx, dir, placement, 'generated')));
    }
    return items;
  },
};
