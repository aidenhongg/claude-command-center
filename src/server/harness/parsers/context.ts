/**
 * Context: CLAUDE.md across all levels + rules/*.md (SPEC §5.2 — additive, never
 * a collision). Renamed from `memory` — that module name now means per-project
 * auto-memory (see `memory.ts`). CLAUDE.md and rules WITHOUT a `paths:`
 * frontmatter are always-loaded. One level of `@imports` is resolved for the
 * budget; unresolved imports get a `broken-ref` flag. A missing CLAUDE.md is
 * normal (no item).
 */
import { homedir } from 'node:os';
import { resolve, dirname, basename } from 'node:path';
import type { Flag, HarnessItem } from '../../../shared/types.js';
import { FILES, PERSONAL_DIR } from '../../../shared/paths-spec.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { ancestorClaudeMdFiles, claudeMdFiles, rulesDirs, type ScopedFile } from '../paths.js';
import { walkFiles } from './read.js';
import { parseFrontmatter } from './frontmatter.js';
import { makeItem, parseErrorFlag, fileBaseName, type Parser, type ParseContext } from './types.js';

/** References like `@./notes.md` or `@~/.claude/foo.md` (one level). */
function extractImports(text: string): string[] {
  return [...text.matchAll(/(?:^|[^\w@])@([^\s]+\.md)\b/gi)]
    .map((m) => m[1])
    .filter((x): x is string => x != null);
}

async function resolveImports(
  ctx: ParseContext,
  fromPath: string,
  imports: string[],
): Promise<{ importedTokens: number; broken: string[] }> {
  let importedTokens = 0;
  const broken: string[] = [];
  for (const imp of imports) {
    const abs = imp.startsWith('~')
      ? resolve(homedir(), imp.slice(1).replace(/^[\\/]+/, ''))
      : resolve(dirname(fromPath), imp);
    const read = await ctx.safeReadText(abs);
    if (read.ok) importedTokens += ctx.countTokens(read.text, { path: abs, mtime: read.mtime });
    else broken.push(imp);
  }
  return { importedTokens, broken };
}

function claudeMdLabel(file: ScopedFile): string {
  // Ancestor levels need the parent dir to be tellable apart (~ ⇒ home).
  if (file.scope === 'ancestor') {
    const dir = dirname(file.path);
    const name = dir === resolve(homedir()) ? '~' : basename(dir);
    return name ? `${name}/${FILES.claudeMd}` : file.path;
  }
  return file.scope === 'project' &&
    file.path.includes(`${PERSONAL_DIR}`) &&
    file.path.endsWith(FILES.claudeMd)
    ? `${PERSONAL_DIR}/${FILES.claudeMd}`
    : (file.path.split(/[\\/]/).pop() ?? FILES.claudeMd);
}

export const contextParser: Parser = {
  module: 'context',
  async scan(ctx) {
    const items: HarnessItem[] = [];

    for (const file of [...claudeMdFiles(ctx.roots), ...ancestorClaudeMdFiles(ctx.roots)]) {
      const read = await ctx.safeReadText(file.path);
      if (!read.ok) continue; // a missing CLAUDE.md at a level is normal
      const tokens = ctx.countTokens(read.text, { path: file.path, mtime: read.mtime });
      const imports = extractImports(read.text);
      const { importedTokens, broken } = await resolveImports(ctx, file.path, imports);
      const flags: Flag[] = broken.map((p) => ({
        kind: 'broken-ref',
        severity: 'warn',
        message: `missing import: ${p}`,
      }));
      items.push(
        makeItem({
          module: 'context',
          name: claudeMdLabel(file),
          authorship: file.authorship,
          scope: file.scope,
          projectPath: file.projectPath,
          source: file.source,
          filePath: file.path,
          tokens,
          alwaysLoaded: true,
          meta: { imports, importedTokens },
          flags,
          // An ancestor file yields one item PER project beneath it — the
          // project binding must disambiguate ids (buildId is path-keyed).
          ...(file.scope === 'ancestor' && file.projectPath !== null
            ? { subkey: file.projectPath }
            : {}),
        }),
      );
    }

    for (const root of rulesDirs(ctx.roots)) {
      const placement = {
        authorship: root.authorship,
        scope: root.scope,
        projectPath: root.projectPath,
        source: root.source,
      };
      const files = await walkFiles(root.dir, (n) => n.endsWith('.md'));
      for (const file of files) {
        const read = await ctx.safeReadText(file);
        if (!read.ok) {
          ctx.logger.warn(DiagnosticCode.READ_ERROR, 'could not read rule', { path: file });
          items.push(
            makeItem({
              module: 'context',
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
        let hasPaths = false;
        try {
          hasPaths = parseFrontmatter(read.text).data['paths'] != null;
        } catch {
          /* unparseable frontmatter → treat as unconditional (always-loaded) */
        }
        items.push(
          makeItem({
            module: 'context',
            name: fileBaseName(file),
            ...placement,
            filePath: file,
            tokens,
            alwaysLoaded: !hasPaths,
            meta: { hasPathsFrontmatter: hasPaths },
          }),
        );
      }
    }

    return items;
  },
};
