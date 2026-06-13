/**
 * Skills: SKILL.md directories (personal/projects/plugin). Discovery contract
 * (SPEC §4): one level — `skills/<name>/SKILL.md` is the entrypoint; anything
 * deeper inside a skill directory is that skill's private assets, never a skill
 * itself (Claude Code does not load nested SKILL.md files). Two token numbers —
 * the description is always-loaded; the body loads on demand (SPEC §7.1). Bad
 * frontmatter degrades to a parse-error item with the body still shown (§8.3).
 */
import { join, basename } from 'node:path';
import type { HarnessItem } from '../../../shared/types.js';
import { DIRS, FILES } from '../../../shared/paths-spec.js';
import { CLAUDE_CODE_SOURCE } from '../../../shared/constants.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { componentConfigRoots } from '../paths.js';
import { getCatalog } from '../builtins/catalog.js';
import { listChildDirs, walkFiles } from './read.js';
import { parseFrontmatter, asString } from './frontmatter.js';
import { makeItem, parseErrorFlag, type Parser } from './types.js';

export const skillsParser: Parser = {
  module: 'skill',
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
      const dirs = await listChildDirs(join(root.dir, DIRS.skills));
      for (const dir of dirs) {
        const dirName = basename(dir);
        const file = join(dir, FILES.skill);
        const read = await ctx.safeReadText(file);
        if (!read.ok) {
          if ((read.error as NodeJS.ErrnoException).code === 'ENOENT') {
            // dir under skills/ with no SKILL.md: not a skill. If SKILL.md exists
            // deeper, the user likely nested a skill one level too far — Claude
            // Code only loads skills/<name>/SKILL.md.
            const buried = await walkFiles(dir, (n) => n === FILES.skill);
            if (buried.length > 0) {
              ctx.logger.warn(
                DiagnosticCode.MISPLACED_SKILL,
                `no SKILL.md entrypoint, but ${buried.length} nested SKILL.md found — Claude Code only loads skills/<name>/SKILL.md`,
                { path: dir, detail: { nested: buried.length } },
              );
            }
            continue;
          }
          ctx.logger.warn(DiagnosticCode.READ_ERROR, 'could not read SKILL.md', { path: file });
          items.push(
            makeItem({
              module: 'skill',
              name: dirName,
              ...placement,
              filePath: file,
              tokens: null,
              alwaysLoaded: false,
              meta: {},
              flags: [parseErrorFlag('could not read SKILL.md')],
            }),
          );
          continue;
        }
        const tokens = ctx.countTokens(read.text, { path: file, mtime: read.mtime });
        try {
          const { data, body } = parseFrontmatter(read.text);
          // Claude Code keys a skill by its DIRECTORY name (SPEC §4:
          // skills/<name>/SKILL.md). Verified live 2026-06-10: a frontmatter
          // `name:` differing from the dir is ignored by both the session's
          // skill list and `skillOverrides` — so the dir name must be the
          // item identity (display, collisions, toggle key). A differing
          // frontmatter name is surfaced as metadata only.
          const frontmatterName = asString(data['name']);
          const description = asString(data['description']) ?? '';
          const meta: Record<string, unknown> = { description };
          if (frontmatterName != null && frontmatterName !== dirName) {
            meta['frontmatterName'] = frontmatterName;
          }
          if (data['model'] != null) meta['model'] = data['model'];
          if (data['allowed-tools'] != null) meta['allowedTools'] = data['allowed-tools'];
          items.push(
            makeItem({
              module: 'skill',
              name: dirName,
              ...placement,
              filePath: file,
              tokens,
              descriptionTokens: ctx.countTokens(description),
              bodyTokens: ctx.countTokens(body),
              alwaysLoaded: true,
              meta,
            }),
          );
        } catch {
          ctx.logger.warn(DiagnosticCode.PARSE_ERROR, 'invalid SKILL.md frontmatter', {
            path: file,
          });
          items.push(
            makeItem({
              module: 'skill',
              name: dirName,
              ...placement,
              filePath: file,
              tokens,
              descriptionTokens: 0,
              bodyTokens: tokens,
              alwaysLoaded: true,
              meta: {},
              flags: [parseErrorFlag('invalid frontmatter')],
            }),
          );
        }
      }
    }
    // Bundled (anthropic) skills, generated from the Claude Code docs (ERRORS
    // B10): they load in every session, so they join the unbound corpus —
    // collisions with same-named personal/plugin/project skills finally tag,
    // and the Personal tab lists them. Inventory rows like the tools catalog:
    // no backing file, no token claim, and deliberately outside the §7.2
    // budget (the docs text is not the binary's actual skill-list wording).
    for (const skill of getCatalog().skills) {
      items.push(
        makeItem({
          module: 'skill',
          name: skill.name,
          authorship: 'anthropic',
          scope: null,
          projectPath: null,
          source: CLAUDE_CODE_SOURCE,
          filePath: null,
          tokens: null,
          alwaysLoaded: false,
          meta: { description: skill.description },
          subkey: skill.name,
        }),
      );
    }
    return items;
  },
};
