/**
 * Settings: settings.json / settings.local.json / managed-settings.json — one
 * item per file. Settings are data-only (never rendered in the GUI; the tab
 * header ⚙/✓ buttons open these files): the item's meta retains
 * permissions/skillOverrides/disabledMcpjsonServers so the disabled pass works
 * off this single read, and hooks come from the same files. Invalid JSON
 * degrades to a parse-error item (and the write path blocks saving invalid
 * JSON, §9). A missing file is normal.
 */
import { basename } from 'node:path';
import type { Flag, HarnessItem } from '../../../shared/types.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { settingsFiles } from '../paths.js';
import { asRecord } from './frontmatter.js';
import { makeItem, parseErrorFlag, type Parser } from './types.js';

/** Keys retained on the file item (env redacted later by the redact pass). */
const RETAINED_KEYS = [
  'model',
  'permissions',
  'env',
  'statusLine',
  'skillOverrides',
  'disabledMcpjsonServers',
] as const;

export const settingsParser: Parser = {
  module: 'setting',
  async scan(ctx) {
    const items: HarnessItem[] = [];
    for (const file of settingsFiles(ctx.roots)) {
      const read = await ctx.safeReadText(file.path);
      if (!read.ok) continue;
      const placement = {
        authorship: file.authorship,
        scope: file.scope,
        projectPath: file.projectPath,
        source: file.source,
      };
      const fileName = basename(file.path);
      const tokens = ctx.countTokens(read.text, { path: file.path, mtime: read.mtime });
      const meta: Record<string, unknown> = {};
      const flags: Flag[] = [];
      try {
        const json = asRecord(JSON.parse(read.text)) ?? {};
        for (const k of RETAINED_KEYS) {
          if (json[k] != null) meta[k] = json[k];
        }
        if (json['autoMemoryDirectory'] != null) {
          ctx.logger.info(
            DiagnosticCode.CUSTOM_MEMORY_DIR,
            'custom memory dir not scanned (v2 default-location only)',
            { path: file.path },
          );
        }
      } catch {
        ctx.logger.warn(DiagnosticCode.INVALID_JSON, 'invalid settings JSON', { path: file.path });
        flags.push(parseErrorFlag('invalid JSON'));
      }
      items.push(
        makeItem({
          module: 'setting',
          name: fileName,
          ...placement,
          filePath: file.path,
          tokens,
          alwaysLoaded: false,
          meta,
          flags,
        }),
      );
    }
    return items;
  },
};
