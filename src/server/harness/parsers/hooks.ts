/**
 * Hooks: the `hooks` block inside each settings.json (all placements) → one item
 * per hook command. Editability follows the backing settings file (managed RO). A
 * malformed hooks shape logs a TYPE_MISMATCH and is skipped; invalid JSON is
 * surfaced by the settings parser (which owns the file item), so we skip quietly.
 */
import { createHash } from 'node:crypto';
import type { HarnessItem } from '../../../shared/types.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { settingsFiles } from '../paths.js';
import { asRecord, asString } from './frontmatter.js';
import { makeItem, type Parser } from './types.js';

export const hooksParser: Parser = {
  module: 'hook',
  async scan(ctx) {
    const items: HarnessItem[] = [];
    for (const file of settingsFiles(ctx.roots)) {
      const read = await ctx.safeReadText(file.path);
      if (!read.ok) continue;
      let json: unknown;
      try {
        json = JSON.parse(read.text);
      } catch {
        continue; // settings parser reports the invalid-JSON parse-error
      }
      const hooks = asRecord(asRecord(json)?.['hooks']);
      if (asRecord(json)?.['hooks'] != null && hooks == null) {
        ctx.logger.warn(DiagnosticCode.TYPE_MISMATCH, 'hooks is not an object', {
          path: file.path,
          detail: { expected: 'object', got: typeof asRecord(json)?.['hooks'] },
        });
        continue;
      }
      if (hooks == null) continue;

      for (const [event, groupsRaw] of Object.entries(hooks)) {
        const groups = Array.isArray(groupsRaw) ? groupsRaw : [groupsRaw];
        for (const group of groups) {
          const g = asRecord(group);
          if (g == null) continue;
          const matcher = asString(g['matcher']) ?? '*';
          // Support both `{matcher, hooks:[{type,command}]}` and a bare `{type,command}`.
          const hookList = Array.isArray(g['hooks']) ? g['hooks'] : g['command'] != null ? [g] : [];
          for (const h of hookList) {
            const hook = asRecord(h);
            if (hook == null) continue;
            const command = asString(hook['command']) ?? '';
            const type = asString(hook['type']) ?? 'command';
            items.push(
              makeItem({
                module: 'hook',
                name: `${event}:${matcher}`,
                authorship: file.authorship,
                scope: file.scope,
                projectPath: file.projectPath,
                source: file.source,
                filePath: file.path,
                tokens: null,
                alwaysLoaded: false,
                meta: { event, matcher, type, command },
                // Hash the command into the id — a raw slice would leak secrets
                // embedded in the command string into `item.id`, which (unlike
                // `meta`) is never redacted (SPEC §11.4). The hash still
                // disambiguates multiple hooks sharing one event:matcher.
                subkey: `${event}:${matcher}:${createHash('sha1').update(command).digest('hex').slice(0, 12)}`,
              }),
            );
          }
        }
      }
    }
    return items;
  },
};
