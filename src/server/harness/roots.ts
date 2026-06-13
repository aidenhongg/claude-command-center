/**
 * Resolve the filesystem roots (SPEC §4). Home/cwd/platform are injectable so
 * tests can point at fixtures. Projects are enumerated from the
 * ~/.claude/projects/ state dirs — the authoritative record of everywhere Claude
 * Code has run — by recovering each dir's real path from a session transcript's
 * `cwd` (the lossy dir-name encoding is never decoded; SPEC §4). ~/.claude.json's
 * `projects` map is kept only as a fallback exact-path rescue for memory-only
 * state dirs. The cwd (with a project marker) and an explicit `--project` are
 * merged in; the list is deduped case-insensitively and sorted. One scan covers
 * them all; the UI's views are pure client-side filters.
 */
import { homedir } from 'node:os';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Roots } from '../../shared/types.js';
import {
  PERSONAL_DIR,
  APP_DIR,
  CLAUDE_JSON,
  FILES,
  STATE,
  encodeProjectStateDir,
  managedDirCandidates,
} from '../../shared/paths-spec.js';
import type { Logger } from '../diagnostics/logger.js';
import { DiagnosticCode } from '../diagnostics/diagnostic.js';
import { recoverProjectPath } from './projectState.js';

export interface ResolveOptions {
  project?: string | undefined;
  cwd?: string;
  home?: string;
  platform?: string;
  logger?: Logger;
}

export function resolveRoots(opts: ResolveOptions = {}): Roots {
  const home = opts.home ?? homedir();
  const cwd = opts.cwd ?? process.cwd();
  const platform = opts.platform ?? process.platform;
  const claudeJson = join(home, CLAUDE_JSON);

  const current = opts.project
    ? resolve(opts.project) // user override always wins (SPEC §4.1)
    : hasProjectMarker(cwd)
      ? resolve(cwd)
      : null;

  const personal = join(home, PERSONAL_DIR);
  const stateRoot = join(personal, STATE.projects);
  // The on-disk state-dir name set is BOTH what we enumerate projects from and
  // what canonicalizes case-variant paths: the survivor's casing drives the
  // displayed path AND the encoded state-dir name, so prefer the variant whose
  // state dir actually exists — by EXACT entry name via readdir (existsSync
  // cannot discriminate case on a case-insensitive filesystem).
  const stateDirNames = listStateDirNames(personal);
  // ~/.claude.json is no longer the source of truth — only a fallback exact-path
  // map (encoded state-dir name → real path) for state dirs that hold memory but
  // no session transcript to recover a `cwd` from.
  const claudeJsonByEncoded = new Map<string, string>();
  for (const key of claudeJsonProjectKeys(claudeJson)) {
    const abs = resolve(key);
    claudeJsonByEncoded.set(encodeProjectStateDir(abs), abs);
  }
  const seen = new Map<string, string>(); // normalized → canonical original
  const add = (p: string): void => {
    const abs = resolve(p);
    const key = abs.toLowerCase();
    const prev = seen.get(key);
    if (prev === undefined) {
      seen.set(key, abs);
      return;
    }
    if (prev === abs) return;
    const keep = stateDirNames.has(encodeProjectStateDir(prev))
      ? prev
      : stateDirNames.has(encodeProjectStateDir(abs))
        ? abs
        : prev;
    seen.set(key, keep);
    opts.logger?.info(
      DiagnosticCode.CASE_DUPLICATE_PROJECT,
      `case-duplicate project keys collapsed — keeping '${keep}'`,
      { path: keep, detail: { variants: [prev, abs] } },
    );
  };

  // The home dir as a "project" is the §4.1 exception: its CONFIG tree is the
  // personal scope (scanning it as a project would re-emit every personal item),
  // but its per-project STATE (memory, generated workflows) is real — record it
  // as `homeProject` so it surfaces as a state-only project tab. Case variants
  // converge with the same on-disk state-dir-casing preference as `add()`.
  let homeProject: string | null = null;
  const considerHome = (abs: string): void => {
    if (homeProject === null || homeProject === abs) {
      homeProject = abs;
      return;
    }
    const keep = stateDirNames.has(encodeProjectStateDir(homeProject))
      ? homeProject
      : stateDirNames.has(encodeProjectStateDir(abs))
        ? abs
        : homeProject;
    opts.logger?.info(
      DiagnosticCode.CASE_DUPLICATE_PROJECT,
      `case-duplicate home-project keys collapsed — keeping '${keep}'`,
      { path: keep, detail: { variants: [homeProject, abs] } },
    );
    homeProject = keep;
  };

  const homeKey = resolve(home).toLowerCase();
  // Enumerate from the state dirs (SPEC §4.1): each is somewhere Claude Code has
  // run. Recover its real path from a session `cwd`, falling back to the
  // ~/.claude.json exact-path map for memory-only dirs; an unrecoverable dir is
  // logged and skipped, never guessed (the encoding is not decodable).
  for (const dirName of stateDirNames) {
    const recovered =
      recoverProjectPath(join(stateRoot, dirName)) ?? claudeJsonByEncoded.get(dirName) ?? null;
    if (recovered === null) {
      opts.logger?.info(
        DiagnosticCode.PROJECT_UNRESOLVED,
        'project state dir has no recoverable path (no session cwd, not in ~/.claude.json) — skipped',
        { path: join(stateRoot, dirName) },
      );
      continue;
    }
    const abs = resolve(recovered);
    if (abs.toLowerCase() === homeKey) {
      considerHome(abs);
      opts.logger?.info(
        DiagnosticCode.HOME_PROJECT_SKIPPED,
        'home directory is a project — config tree skipped (personal scope covers it); its state is shown as a project tab',
        { path: abs },
      );
      continue;
    }
    if (!existsSync(abs)) {
      opts.logger?.info(DiagnosticCode.STALE_PROJECT, 'project no longer exists on disk', {
        path: abs,
      });
      continue;
    }
    add(abs);
  }
  // A cwd/--project at the home dir routes the same way (every Claude user's
  // home carries the `.claude` marker — adding it as a full project would
  // duplicate the whole personal corpus).
  if (current) {
    if (current.toLowerCase() === homeKey) considerHome(current);
    else add(current);
  }

  const projects = [...seen.values()].sort((a, b) => a.localeCompare(b));
  flagNestedProjects(projects, homeKey, opts.logger);

  return {
    personal,
    claudeJson,
    appHome: join(home, APP_DIR),
    projects,
    homeProject,
    currentProject: current,
    managed: firstExisting(managedDirCandidates(platform)),
  };
}

/**
 * ERRORS B8 (interim): real Claude Code loads `.claude/{skills,commands,agents}`
 * and settings from EVERY ancestor directory, so a nested project's sessions load
 * ancestor components that appear in no tab, budget, or collision context. Until
 * ancestor component dirs are modeled (deferred — SPEC §14), record the gap per
 * affected project. The home dir is excluded: its `.claude` IS the personal scope
 * (loads everywhere, already counted once per view).
 */
function flagNestedProjects(projects: string[], homeKey: string, logger?: Logger): void {
  for (const project of projects) {
    const ancestors: string[] = [];
    for (let dir = dirname(project); ; dir = dirname(dir)) {
      if (dir.toLowerCase() !== homeKey && existsSync(join(dir, PERSONAL_DIR))) {
        ancestors.push(dir);
      }
      if (dirname(dir) === dir) break;
    }
    if (ancestors.length === 0) continue;
    logger?.info(
      DiagnosticCode.NESTED_PROJECT,
      'project sits beneath a .claude-bearing directory — its sessions load those ancestor components, which are not modeled (collisions/budget may under-count)',
      { path: project, detail: { ancestors } },
    );
  }
}

/** Exact on-disk entry names under ~/.claude/projects (missing dir → empty). */
function listStateDirNames(personal: string): Set<string> {
  try {
    return new Set(readdirSync(join(personal, STATE.projects)));
  } catch {
    return new Set();
  }
}

function claudeJsonProjectKeys(claudeJson: string): string[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(claudeJson, 'utf8'));
    const projects = (parsed as Record<string, unknown> | null)?.['projects'];
    if (projects && typeof projects === 'object' && !Array.isArray(projects)) {
      return Object.keys(projects);
    }
  } catch {
    /* missing or malformed ~/.claude.json — no known projects */
  }
  return [];
}

export function hasProjectMarker(dir: string): boolean {
  return (
    existsSync(join(dir, PERSONAL_DIR)) ||
    existsSync(join(dir, FILES.claudeMd)) ||
    existsSync(join(dir, FILES.mcp))
  );
}

function firstExisting(candidates: string[]): string | null {
  for (const c of candidates) if (existsSync(c)) return c;
  return null;
}
