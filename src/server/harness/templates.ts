/**
 * Server-side creation templates for `POST /api/items` (the web never builds
 * file content). `planCreate` maps (module, target, name) → the absolute path +
 * minimal starter content, or throws AppError(422 NO_CREATE) for modules with no
 * backing file of their own (tools are built in; plugins are installed; hooks
 * and MCP fragments live inside config files the user should edit directly).
 */
import { join } from 'node:path';
import type { ItemCreate, Roots } from '../../shared/types.js';
import { AppError } from '../../shared/errors.js';
import { DIRS, FILES, PERSONAL_DIR, STATE } from '../../shared/paths-spec.js';
import { projectStateDir, stateProjects } from './paths.js';

export interface CreateSpec {
  path: string;
  content: string;
}

const NO_CREATE_REASONS: Partial<Record<ItemCreate['module'], string>> = {
  tool: 'Harness tools are built into Claude Code.',
  plugin: 'Plugins are installed, not created — use a marketplace.',
  hook: 'Hooks live inside a settings file — edit the backing settings.json.',
  mcp: 'MCP servers live inside .mcp.json / ~/.claude.json — edit the backing file.',
};

function frontmatter(name: string): string {
  return `---\nname: ${name}\ndescription: \n---\n\n`;
}

/** The `.claude`-style config root for a personal/project target. */
function configRoot(
  target: ItemCreate['target'],
  roots: Roots,
  projectPath: string | null,
): string {
  return target.scope === 'personal' || projectPath === null
    ? roots.personal
    : join(projectPath, PERSONAL_DIR);
}

export function planCreate(body: ItemCreate, roots: Roots): CreateSpec {
  const { module, target, name } = body;

  const noCreate = NO_CREATE_REASONS[module];
  if (noCreate) throw new AppError('NO_CREATE', 422, noCreate);

  // Resolve + validate the project binding once.
  let projectPath: string | null = null;
  if (target.scope !== 'personal') {
    projectPath = target.projectPath ?? null;
    if (projectPath !== null) {
      const known = stateProjects(roots).find(
        (p) => p.toLowerCase() === projectPath?.toLowerCase(),
      );
      if (!known) throw new AppError('UNKNOWN_PROJECT', 422, 'Unknown project path.');
      projectPath = known;
    } else if (target.scope === 'project') {
      throw new AppError('VALIDATION_ERROR', 422, 'A project-scope item needs a projectPath.');
    }
    // scope 'local' with no projectPath = the personal-machine local file.
  }
  // The home project is state-only (SPEC §4.1): its memory state dir is real,
  // but a component create would land in <home>/.claude — the PERSONAL scope —
  // and re-home to the Personal tab. Refuse loudly rather than misdirect.
  if (projectPath !== null && projectPath === roots.homeProject && module !== 'memory') {
    throw new AppError(
      'VALIDATION_ERROR',
      422,
      "The home project's config dir is the personal scope — create the item as personal instead.",
    );
  }

  const root = configRoot(target, roots, projectPath);

  switch (module) {
    case 'skill':
      return { path: join(root, DIRS.skills, name, FILES.skill), content: frontmatter(name) };
    case 'command':
      return {
        path: join(root, DIRS.commands, `${name}.md`),
        content: `---\ndescription: \n---\n\n`,
      };
    case 'workflow':
      return {
        path: join(root, DIRS.workflows, `${name}.mjs`),
        content: `export const meta = {\n  name: '${name}',\n  description: '',\n};\n`,
      };
    case 'subagent':
      return { path: join(root, DIRS.agents, `${name}.md`), content: frontmatter(name) };
    case 'context': {
      // `CLAUDE` creates the level's CLAUDE.md; any other name creates a rule.
      if (target.scope === 'local') {
        if (projectPath === null)
          throw new AppError('VALIDATION_ERROR', 422, 'A local context file needs a projectPath.');
        return { path: join(projectPath, FILES.claudeLocalMd), content: `# Local instructions\n` };
      }
      if (name.toUpperCase() === 'CLAUDE') {
        const path =
          target.scope === 'personal' || projectPath === null
            ? join(roots.personal, FILES.claudeMd)
            : join(projectPath, FILES.claudeMd);
        return { path, content: `# Instructions\n` };
      }
      return { path: join(root, DIRS.rules, `${name}.md`), content: `# ${name}\n\n` };
    }
    case 'memory': {
      if (projectPath === null)
        throw new AppError('VALIDATION_ERROR', 422, 'Memory is per-project — pick a project.');
      const dir = join(projectStateDir(roots, projectPath), STATE.memory);
      return name.toUpperCase() === 'MEMORY'
        ? { path: join(dir, FILES.memoryIndex), content: '' }
        : { path: join(dir, `${name}.md`), content: frontmatter(name) };
    }
    default:
      throw new AppError('NO_CREATE', 422, `Module '${module}' cannot be created.`);
  }
}
