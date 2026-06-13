/**
 * Commands: markdown files under `.claude/commands` (recursive; personal/
 * projects/plugin). A subdirectory becomes a namespace (git/commit.md →
 * `git:commit`). Frontmatter is optional
 * (SPEC §8.3): when missing the item is name-only; only a read failure is a
 * parse-error. Like skills, the frontmatter description is always-loaded
 * startup context and the body loads on invocation (SPEC §7.1, verified live
 * 2026-06-12 — ERRORS B13), so commands carry the same token split.
 */
import { join, relative, sep } from 'node:path';
import type { HarnessItem } from '../../../shared/types.js';
import { DIRS } from '../../../shared/paths-spec.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { componentConfigRoots } from '../paths.js';
import { walkFiles } from './read.js';
import { parseFrontmatter, asString } from './frontmatter.js';
import { makeItem, parseErrorFlag, type Parser } from './types.js';

export const commandsParser: Parser = {
  module: 'command',
  async scan(ctx) {
    const items: HarnessItem[] = [];
    const roots = [...componentConfigRoots(ctx.roots), ...ctx.pluginRoots];
    for (const root of roots) {
      const placement = {
        authorship: root.authorship,
        scope: root.scope,
        projectPath: root.projectPath,
        source: root.source,
      };
      const dir = join(root.dir, DIRS.commands);
      const files = await walkFiles(dir, (n) => n.endsWith('.md'));
      for (const file of files) {
        const name = relative(dir, file).replace(/\.md$/i, '').split(sep).join(':');
        const read = await ctx.safeReadText(file);
        if (!read.ok) {
          ctx.logger.warn(DiagnosticCode.READ_ERROR, 'could not read command', { path: file });
          items.push(
            makeItem({
              module: 'command',
              name,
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
        const meta: Record<string, unknown> = {};
        // Name-only commands still load and list — they just contribute zero
        // description tokens to the §7.2 budget.
        let descriptionTokens = 0;
        let bodyTokens = tokens;
        try {
          const { data, body } = parseFrontmatter(read.text);
          const description = asString(data['description']);
          if (description != null) meta['description'] = description;
          if (data['argument-hint'] != null) meta['argumentHint'] = data['argument-hint'];
          if (data['allowed-tools'] != null) meta['allowedTools'] = data['allowed-tools'];
          if (data['model'] != null) meta['model'] = data['model'];
          descriptionTokens = ctx.countTokens(description ?? '');
          bodyTokens = ctx.countTokens(body);
        } catch {
          /* commands often have no frontmatter — name-only is fine (SPEC §8.3) */
        }
        items.push(
          makeItem({
            module: 'command',
            name,
            ...placement,
            filePath: file,
            tokens,
            descriptionTokens,
            bodyTokens,
            alwaysLoaded: true,
            meta,
          }),
        );
      }
    }
    return items;
  },
};
