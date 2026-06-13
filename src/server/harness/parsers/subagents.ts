/**
 * Subagents: markdown files under `.claude/agents` (recursive; personal/projects)
 * plus plugin agents. Name from frontmatter `name`, else the filename. Bad
 * frontmatter degrades to a
 * parse-error item (§8.3).
 */
import { join } from 'node:path';
import type { HarnessItem } from '../../../shared/types.js';
import { DIRS } from '../../../shared/paths-spec.js';
import { CLAUDE_CODE_SOURCE } from '../../../shared/constants.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { componentConfigRoots } from '../paths.js';
import { getCatalog } from '../builtins/catalog.js';
import { walkFiles } from './read.js';
import { parseFrontmatter, asString } from './frontmatter.js';
import { makeItem, parseErrorFlag, fileBaseName, type Parser } from './types.js';

export const subagentsParser: Parser = {
  module: 'subagent',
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
      const files = await walkFiles(join(root.dir, DIRS.agents), (n) => n.endsWith('.md'));
      for (const file of files) {
        const read = await ctx.safeReadText(file);
        if (!read.ok) {
          ctx.logger.warn(DiagnosticCode.READ_ERROR, 'could not read agent', { path: file });
          items.push(
            makeItem({
              module: 'subagent',
              name: fileBaseName(file),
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
        try {
          const { data } = parseFrontmatter(read.text);
          const meta: Record<string, unknown> = {};
          const description = asString(data['description']);
          if (description != null) meta['description'] = description;
          if (data['tools'] != null) meta['tools'] = data['tools'];
          if (data['model'] != null) meta['model'] = data['model'];
          // Verified live (ERRORS B6): Claude Code needs the description to route
          // delegation — an undescribed subagent loads in NO session (unlike
          // skills/commands, which load undescribed). Parse-error rows are not
          // marked: what real Claude does with those is unknown.
          const undescribed = !description?.trim();
          items.push(
            makeItem({
              module: 'subagent',
              name: asString(data['name']) ?? fileBaseName(file),
              ...placement,
              filePath: file,
              tokens,
              alwaysLoaded: false,
              meta,
              ...(undescribed
                ? {
                    inactive:
                      "no description — real sessions won't load this subagent until you add one",
                  }
                : {}),
            }),
          );
        } catch {
          ctx.logger.warn(DiagnosticCode.PARSE_ERROR, 'invalid agent frontmatter', { path: file });
          items.push(
            makeItem({
              module: 'subagent',
              name: fileBaseName(file),
              ...placement,
              filePath: file,
              tokens,
              alwaysLoaded: false,
              meta: {},
              flags: [parseErrorFlag('invalid frontmatter')],
            }),
          );
        }
      }
    }
    // Built-in (anthropic) subagent types, generated from the Claude Code docs
    // (ERRORS B10): registered in every interactive session, so they join the
    // unbound corpus for collisions and the Personal tab. Inventory rows like
    // the tools catalog (no file, no token claim); the agent-deny toggle works
    // on them unchanged — the docs explicitly bless `Agent(<name>)` denies for
    // built-in types.
    for (const agent of getCatalog().subagents) {
      items.push(
        makeItem({
          module: 'subagent',
          name: agent.name,
          authorship: 'anthropic',
          scope: null,
          projectPath: null,
          source: CLAUDE_CODE_SOURCE,
          filePath: null,
          tokens: null,
          alwaysLoaded: false,
          meta: { description: agent.description, model: agent.model },
          subkey: agent.name,
        }),
      );
    }
    return items;
  },
};
