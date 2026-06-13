/**
 * Build absolute per-module paths from resolved {@link Roots} + the fs-free
 * templates in `paths-spec.ts`, and derive the path allowlist. This is the only
 * place that knows the on-disk layout, so read locations stay consistent and the
 * write allowlist cannot drift from the editability matrix. Every entry carries
 * the (authorship, scope, projectPath) triple parsers stamp onto their items.
 */
import { dirname, join } from 'node:path';
import type {
  Roots,
  Authorship,
  ScopeTag,
  AllowRoots,
  SettingsFilePair,
} from '../../shared/types.js';
import {
  DIRS,
  FILES,
  KNOWN_MARKETPLACES,
  PERSONAL_DIR,
  PLUGIN_CACHE,
  STATE,
  encodeProjectStateDir,
} from '../../shared/paths-spec.js';

export interface Placement {
  authorship: Authorship;
  scope: ScopeTag | null;
  projectPath: string | null;
  source: string;
}

/** A directory that contains component subdirs (skills/, commands/, agents/, …). */
export interface ScopedDir extends Placement {
  dir: string;
}

/** A single backing file with its placement. */
export interface ScopedFile extends Placement {
  path: string;
}

const personalPlacement: Placement = {
  authorship: 'user',
  scope: 'personal',
  projectPath: null,
  source: 'personal',
};

function projectPlacement(projectPath: string): Placement {
  return { authorship: 'user', scope: 'project', projectPath, source: 'project' };
}

function localPlacement(projectPath: string | null): Placement {
  return { authorship: 'user', scope: 'local', projectPath, source: 'local' };
}

const managedPlacement: Placement = {
  authorship: 'organization',
  scope: null,
  projectPath: null,
  source: 'managed',
};

/** Personal + every project's config root that holds component subdirectories. */
export function componentConfigRoots(roots: Roots): ScopedDir[] {
  return [
    { ...personalPlacement, dir: roots.personal },
    ...roots.projects.map((p) => ({ ...projectPlacement(p), dir: join(p, PERSONAL_DIR) })),
  ];
}

/** Absolute path to the LEGACY personal plugin cache (~/.claude/plugins/cache). */
export function pluginCacheDir(roots: Roots): string {
  return join(roots.personal, DIRS.plugins, PLUGIN_CACHE);
}

/** Absolute path to the marketplace registry (~/.claude/plugins/known_marketplaces.json). */
export function knownMarketplacesFile(roots: Roots): string {
  return join(roots.personal, DIRS.plugins, KNOWN_MARKETPLACES);
}

/** A project's state dir under ~/.claude/projects (auto-memory, generated workflows). */
export function projectStateDir(roots: Roots, projectPath: string): string {
  return join(roots.personal, STATE.projects, encodeProjectStateDir(projectPath));
}

/**
 * Projects whose per-project STATE dirs we scan: every known project plus the
 * home-as-project exception (SPEC §4.1 — home's config tree is the personal
 * scope, but its memory/generated-workflow state is real and project-bound).
 */
export function stateProjects(roots: Roots): string[] {
  return roots.homeProject ? [...roots.projects, roots.homeProject] : roots.projects;
}

/**
 * Projects whose home-ROOT project FILES (`<P>/CLAUDE.md`, `<P>/CLAUDE.local.md`,
 * `<P>/.mcp.json`) we bind: every known project PLUS the home-as-project (B15/D4).
 * A home-cwd session loads those root files at *project* level, so they bind to
 * the home tab — but the `<home>/.claude` tree stays the personal scope (it is
 * NOT a `projectFileRoots` member; that exception lives here in one place, like
 * {@link stateProjects}). Note: this concerns only the three ROOT files, never
 * the `<P>/.claude/CLAUDE.md` variant, which {@link claudeMdFiles} keeps on
 * `roots.projects` so home's personal CLAUDE.md is never double-listed.
 */
export function projectFileRoots(roots: Roots): string[] {
  return roots.homeProject ? [...roots.projects, roots.homeProject] : roots.projects;
}

/** Every CLAUDE.md across placements (SPEC §5.2 — additive). */
export function claudeMdFiles(roots: Roots): ScopedFile[] {
  const out: ScopedFile[] = [{ ...personalPlacement, path: join(roots.personal, FILES.claudeMd) }];
  for (const p of roots.projects) {
    out.push({ ...projectPlacement(p), path: join(p, FILES.claudeMd) });
    out.push({ ...projectPlacement(p), path: join(p, PERSONAL_DIR, FILES.claudeMd) });
    out.push({ ...localPlacement(p), path: join(p, FILES.claudeLocalMd) });
  }
  // B15/D4: the home-as-project gets its root-level CLAUDE.md / CLAUDE.local.md
  // bound to the home tab — but NOT <home>/.claude/CLAUDE.md, which IS the
  // personal CLAUDE.md emitted above; re-binding it would double-list the
  // personal corpus (§4.1, HOME_PROJECT_SKIPPED).
  if (roots.homeProject) {
    out.push({
      ...projectPlacement(roots.homeProject),
      path: join(roots.homeProject, FILES.claudeMd),
    });
    out.push({
      ...localPlacement(roots.homeProject),
      path: join(roots.homeProject, FILES.claudeLocalMd),
    });
  }
  if (roots.managed) {
    out.push({ ...managedPlacement, path: join(roots.managed, FILES.claudeMd) });
  }
  return out;
}

/**
 * Ancestor CLAUDE.md candidates (SPEC §4): real Claude Code reads CLAUDE.md
 * from the cwd and EVERY parent directory up to the filesystem root, so each
 * project also loads its parent chain (the project's own level is covered
 * above; nested parent projects appear here too — faithfully, their CLAUDE.md
 * loads in the child's sessions). One entry per (file, project): the same
 * physical file loads with every project beneath it. Pure enumeration —
 * a missing file at any level is normal and yields no item (context parser).
 */
export function ancestorClaudeMdFiles(roots: Roots): ScopedFile[] {
  const out: ScopedFile[] = [];
  for (const p of roots.projects) {
    for (let dir = dirname(p); ; dir = dirname(dir)) {
      out.push({
        authorship: 'user',
        scope: 'ancestor',
        projectPath: p,
        source: 'ancestor',
        path: join(dir, FILES.claudeMd),
      });
      if (dirname(dir) === dir) break;
    }
  }
  return out;
}

/** rules/ directories (personal + every project). */
export function rulesDirs(roots: Roots): ScopedDir[] {
  return [
    { ...personalPlacement, dir: join(roots.personal, DIRS.rules) },
    ...roots.projects.map((p) => ({
      ...projectPlacement(p),
      dir: join(p, PERSONAL_DIR, DIRS.rules),
    })),
  ];
}

/** settings.json / settings.local.json / managed-settings.json across placements. */
export function settingsFiles(roots: Roots): ScopedFile[] {
  const out: ScopedFile[] = [
    { ...personalPlacement, path: join(roots.personal, FILES.settings) },
    // The personal-machine local file (real on some machines; also covers a
    // home-dir "project" skipped by resolveRoots).
    { ...localPlacement(null), path: join(roots.personal, FILES.settingsLocal) },
  ];
  for (const p of roots.projects) {
    out.push({ ...projectPlacement(p), path: join(p, PERSONAL_DIR, FILES.settings) });
    out.push({ ...localPlacement(p), path: join(p, PERSONAL_DIR, FILES.settingsLocal) });
  }
  if (roots.managed) {
    out.push({ ...managedPlacement, path: join(roots.managed, FILES.managedSettings) });
  }
  return out;
}

/** A project's settings.local.json — the one file toggles ever write. */
export function projectLocalSettingsFile(projectPath: string): string {
  return join(projectPath, PERSONAL_DIR, FILES.settingsLocal);
}

/** The settings pair behind a tab's ⚙/✓ buttons (personal when no project given). */
export function tabSettingsFiles(roots: Roots, projectPath?: string): SettingsFilePair {
  const dir = projectPath ? join(projectPath, PERSONAL_DIR) : roots.personal;
  return { settings: join(dir, FILES.settings), settingsLocal: join(dir, FILES.settingsLocal) };
}

/** Every project's `.mcp.json` (the only editable MCP config) — incl. home root (B15/D4). */
export function projectMcpFiles(roots: Roots): { projectPath: string; path: string }[] {
  return projectFileRoots(roots).map((p) => ({ projectPath: p, path: join(p, FILES.mcp) }));
}

/**
 * Path allowlist (SPEC §11.2). Read covers everything we display; write is the
 * editable subset; `readonly` carves out RO subtrees inside write roots (the
 * plugin cache). ~/.claude.json and managed paths are read-only by being absent
 * from `write`. Project state dirs (memory/workflows) live under the personal
 * root and are therefore read+write already. Ancestor CLAUDE.md entries are
 * EXACT file paths (like a project's CLAUDE.md) — user-owned context that real
 * sessions load, editable under the same authorship rule (SPEC §8.4); the
 * surrounding ancestor directories stay outside the allowlist.
 */
export function buildAllowRoots(roots: Roots): AllowRoots {
  const read: string[] = [roots.personal, roots.claudeJson];
  const write: string[] = [roots.personal];
  const readonly: string[] = [join(roots.personal, DIRS.plugins)];
  for (const p of roots.projects) {
    const projectFiles = [
      join(p, PERSONAL_DIR),
      join(p, FILES.claudeMd),
      join(p, FILES.claudeLocalMd),
      join(p, FILES.mcp),
    ];
    read.push(...projectFiles);
    write.push(...projectFiles);
  }
  // B15/D4: the three home-ROOT project files are user-owned (same rule as
  // <P>/CLAUDE.md) — exact file paths only, never the surrounding home dir.
  // <home>/.claude is already covered by `roots.personal` above.
  if (roots.homeProject) {
    const homeFiles = [
      join(roots.homeProject, FILES.claudeMd),
      join(roots.homeProject, FILES.claudeLocalMd),
      join(roots.homeProject, FILES.mcp),
    ];
    read.push(...homeFiles);
    write.push(...homeFiles);
  }
  const ancestorFiles = [...new Set(ancestorClaudeMdFiles(roots).map((f) => f.path))];
  read.push(...ancestorFiles);
  write.push(...ancestorFiles);
  if (roots.managed) read.push(roots.managed);
  return { read, write, readonly };
}
