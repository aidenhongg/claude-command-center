/**
 * Memory: per-project auto-memory under `~/.claude/projects/<encoded>/memory/`.
 * `MEMORY.md` is the index loaded at startup (always-loaded); topic `*.md` files
 * load on demand. Hand-editing is officially supported, so items are editable
 * (and deletable/creatable via the actions API). A missing memory dir is normal
 * (no items). Custom `autoMemoryDirectory` locations are not scanned — the
 * settings parser records a CUSTOM_MEMORY_DIR diagnostic when one is set.
 */
import { join, basename } from 'node:path';
import type { HarnessItem } from '../../../shared/types.js';
import { FILES, STATE } from '../../../shared/paths-spec.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { projectStateDir, stateProjects } from '../paths.js';
import { walkFiles } from './read.js';
import { makeItem, parseErrorFlag, fileBaseName, type Parser } from './types.js';

export const memoryParser: Parser = {
  module: 'memory',
  async scan(ctx) {
    const items: HarnessItem[] = [];
    for (const projectPath of stateProjects(ctx.roots)) {
      const dir = join(projectStateDir(ctx.roots, projectPath), STATE.memory);
      const placement = {
        authorship: 'user' as const,
        scope: 'project' as const,
        projectPath,
        source: 'project',
      };
      for (const file of await walkFiles(dir, (n) => n.endsWith('.md'))) {
        const isIndex = basename(file) === FILES.memoryIndex;
        const read = await ctx.safeReadText(file);
        if (!read.ok) {
          ctx.logger.warn(DiagnosticCode.READ_ERROR, 'could not read memory file', { path: file });
          items.push(
            makeItem({
              module: 'memory',
              name: isIndex ? FILES.memoryIndex : fileBaseName(file),
              ...placement,
              filePath: file,
              tokens: null,
              alwaysLoaded: false,
              meta: {},
              flags: [parseErrorFlag('could not read file')],
            }),
          );
          continue;
        }
        const tokens = ctx.countTokens(read.text, { path: file, mtime: read.mtime });
        items.push(
          makeItem({
            module: 'memory',
            name: isIndex ? FILES.memoryIndex : fileBaseName(file),
            ...placement,
            filePath: file,
            tokens,
            alwaysLoaded: isIndex, // MEMORY.md loads at startup; topics load on demand
            meta: { kind: isIndex ? 'index' : 'topic' },
          }),
        );
      }
    }
    return items;
  },
};
