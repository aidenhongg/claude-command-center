/**
 * MCP servers: every project's `.mcp.json` (editable) + `~/.claude.json`
 * top-level `mcpServers` (personal, RO) + `projects[<P>].mcpServers` (local, RO,
 * per project). Reading both app-state locations is defensive (SPEC §12.3): if
 * Claude Code's layout differs only the scope tag shifts. Server names are
 * always-loaded; `env` is redacted later.
 */
import { resolve } from 'node:path';
import type { HarnessItem, ScopeTag } from '../../../shared/types.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { projectMcpFiles, stateProjects } from '../paths.js';
import { asRecord } from './frontmatter.js';
import { makeItem, parseErrorFlag, type Parser, type ParseContext } from './types.js';

function addServers(
  items: HarnessItem[],
  servers: Record<string, unknown> | null,
  scope: ScopeTag,
  projectPath: string | null,
  filePath: string,
): void {
  if (servers == null) return;
  for (const [key, cfgRaw] of Object.entries(servers)) {
    const cfg = asRecord(cfgRaw) ?? {};
    const meta: Record<string, unknown> = {
      transport:
        cfg['command'] != null
          ? 'stdio'
          : (cfg['type'] ?? (cfg['url'] != null ? 'remote' : 'unknown')),
    };
    for (const k of ['command', 'args', 'url', 'env', 'autoApprove'] as const) {
      if (cfg[k] != null) meta[k] = cfg[k];
    }
    items.push(
      makeItem({
        module: 'mcp',
        name: key,
        authorship: 'user',
        scope,
        projectPath,
        source: scope,
        filePath,
        tokens: null,
        alwaysLoaded: true,
        meta,
        subkey: projectPath ? `${scope}:${projectPath}:${key}` : `${scope}:${key}`,
      }),
    );
  }
}

/** Find the projects[] key matching a project path (separator/case-tolerant). */
function matchProjectKey(
  projects: Record<string, unknown>,
  projectPath: string,
): string | undefined {
  const target = resolve(projectPath).toLowerCase();
  return Object.keys(projects).find((k) => resolve(k).toLowerCase() === target);
}

export const mcpParser: Parser = {
  module: 'mcp',
  async scan(ctx: ParseContext) {
    const items: HarnessItem[] = [];

    for (const { projectPath, path } of projectMcpFiles(ctx.roots)) {
      const read = await ctx.safeReadText(path);
      if (!read.ok) continue;
      try {
        const json = asRecord(JSON.parse(read.text));
        addServers(items, asRecord(json?.['mcpServers']) ?? json, 'project', projectPath, path);
      } catch {
        ctx.logger.warn(DiagnosticCode.INVALID_JSON, 'invalid .mcp.json', { path });
        items.push(
          makeItem({
            module: 'mcp',
            name: '.mcp.json',
            authorship: 'user',
            scope: 'project',
            projectPath,
            source: 'project',
            filePath: path,
            tokens: null,
            alwaysLoaded: false,
            meta: {},
            flags: [parseErrorFlag('invalid JSON')],
          }),
        );
      }
    }

    const appState = await ctx.safeReadText(ctx.roots.claudeJson);
    if (appState.ok) {
      let json: Record<string, unknown> | null = null;
      try {
        json = asRecord(JSON.parse(appState.text));
      } catch {
        ctx.logger.warn(DiagnosticCode.INVALID_JSON, 'invalid ~/.claude.json', {
          path: ctx.roots.claudeJson,
        });
      }
      if (json) {
        addServers(items, asRecord(json['mcpServers']), 'personal', null, ctx.roots.claudeJson);
        const projects = asRecord(json['projects']);
        if (projects) {
          // stateProjects includes the home-as-project: a home-cwd session also
          // loads projects[<home>].mcpServers as local MCP (B15/D4 — same root
          // cause and fix family as <home>/.mcp.json above).
          for (const projectPath of stateProjects(ctx.roots)) {
            const key = matchProjectKey(projects, projectPath);
            const entry = key != null ? asRecord(projects[key]) : null;
            if (entry) {
              addServers(
                items,
                asRecord(entry['mcpServers']),
                'local',
                projectPath,
                ctx.roots.claudeJson,
              );
            }
          }
        }
      }
    }

    return items;
  },
};
