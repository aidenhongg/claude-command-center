import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resolveRoots } from '../../src/server/harness/roots.js';
import { makeLogger } from '../../src/server/diagnostics/logger.js';
import { STATE, encodeProjectStateDir } from '../../src/shared/paths-spec.js';
import { FIXTURE_PROJECT, FIXTURE_PROJECT2 } from '../setup.js';

// A fresh home per test so seeded ~/.claude/projects state dirs never leak across.
let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'commandhub-roots-'));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

/** This home's state dir for a project (under ~/.claude/projects/<encoded>). */
function stateDir(projectPath: string): string {
  return join(home, '.claude', STATE.projects, encodeProjectStateDir(resolve(projectPath)));
}

/**
 * Seed a session transcript whose first `cwd` recovers `projectPath` — the
 * authoritative signal the resolver reads, exactly like a real state dir.
 */
function writeSession(projectPath: string): void {
  const dir = stateDir(projectPath);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'session.jsonl'),
    JSON.stringify({ type: 'user', cwd: resolve(projectPath) }) + '\n',
    'utf8',
  );
}

/** Seed a memory-only state dir (no transcript → no recoverable cwd). */
function writeMemoryOnly(projectPath: string): void {
  const dir = join(stateDir(projectPath), STATE.memory);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'MEMORY.md'), '- a note\n', 'utf8');
}

/** Seed ~/.claude.json with project keys (the fallback exact-path rescue map). */
function writeClaudeJson(projects: string[]): void {
  const map: Record<string, unknown> = {};
  for (const p of projects) map[resolve(p)] = {};
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: map }), 'utf8');
}

describe('resolveRoots (state-dir enumeration)', () => {
  it('recovers projects from a session cwd; skips a DNE recovery; routes home to homeProject', () => {
    const dne = join(home, 'deleted-project'); // recovered cwd, never created on disk
    writeSession(FIXTURE_PROJECT);
    writeSession(dne);
    writeSession(home); // the home dir as a project
    const logger = makeLogger({ clock: () => 't' });
    // A marker-less cwd never merges — keeps currentProject null and isolates enumeration.
    const roots = resolveRoots({ home, cwd: join(home, 'no-marker'), logger });

    expect(roots.projects).toEqual([resolve(FIXTURE_PROJECT)]);
    expect(roots.currentProject).toBeNull();
    // B7: the home key's config tree stays skipped, but the project is recorded
    // so its state (memory, generated workflows) surfaces as a state-only tab.
    expect(roots.homeProject).toBe(resolve(home));
    const codes = logger.recent().map((d) => d.code);
    expect(codes).toContain('STALE_PROJECT'); // the DNE recovery
    expect(codes).toContain('HOME_PROJECT_SKIPPED');
    expect(logger.recent().every((d) => d.severity === 'info')).toBe(true);
  });

  it('skips a memory-only state dir with PROJECT_UNRESOLVED (the encoding is not decodable)', () => {
    writeMemoryOnly(FIXTURE_PROJECT); // dir present, no transcript, not in ~/.claude.json
    const logger = makeLogger({ clock: () => 't' });
    const roots = resolveRoots({ home, cwd: join(home, 'no-marker'), logger });
    expect(roots.projects).toEqual([]);
    expect(logger.recent().map((d) => d.code)).toContain('PROJECT_UNRESOLVED');
  });

  it('rescues a memory-only state dir via the ~/.claude.json exact-path map', () => {
    writeMemoryOnly(FIXTURE_PROJECT); // no transcript to recover a cwd from...
    writeClaudeJson([FIXTURE_PROJECT]); // ...but a ~/.claude.json key encodes to its dir
    const logger = makeLogger({ clock: () => 't' });
    const roots = resolveRoots({ home, cwd: join(home, 'no-marker'), logger });
    expect(roots.projects).toEqual([resolve(FIXTURE_PROJECT)]);
    expect(logger.recent().map((d) => d.code)).not.toContain('PROJECT_UNRESOLVED');
  });

  it('routes a cwd or --project at the home dir to homeProject, never a full project (B7)', () => {
    mkdirSync(join(home, '.claude'), { recursive: true }); // every real home has the marker
    const viaCwd = resolveRoots({ home, cwd: home });
    expect(viaCwd.projects).toEqual([]);
    expect(viaCwd.homeProject).toBe(resolve(home));
    expect(viaCwd.currentProject).toBe(resolve(home));

    const viaFlag = resolveRoots({ home, cwd: join(home, 'no-marker'), project: home });
    expect(viaFlag.projects).toEqual([]);
    expect(viaFlag.homeProject).toBe(resolve(home));
    expect(viaFlag.currentProject).toBe(resolve(home));
  });

  it('merges a cwd with a project marker and marks it current', () => {
    writeSession(FIXTURE_PROJECT); // enumerated from state
    const roots = resolveRoots({ home, cwd: FIXTURE_PROJECT2 }); // merged from its cwd marker
    expect(roots.projects.sort()).toEqual(
      [resolve(FIXTURE_PROJECT), resolve(FIXTURE_PROJECT2)].sort(),
    );
    expect(roots.currentProject).toBe(resolve(FIXTURE_PROJECT2));
  });

  it('an explicit --project always wins and is included even without a state dir', () => {
    const roots = resolveRoots({ home, cwd: join(home, 'no-marker'), project: FIXTURE_PROJECT });
    expect(roots.currentProject).toBe(resolve(FIXTURE_PROJECT));
    expect(roots.projects).toContain(resolve(FIXTURE_PROJECT));
  });

  it('dedupes case-insensitively across the state dir and the cwd merge', () => {
    writeSession(FIXTURE_PROJECT); // enumerated as the true case
    const roots = resolveRoots({ home, cwd: FIXTURE_PROJECT.toUpperCase() });
    expect(roots.projects).toHaveLength(1);
  });

  it('tolerates a missing projects dir / malformed ~/.claude.json → no projects', () => {
    writeFileSync(join(home, '.claude.json'), '{ nope', 'utf8'); // malformed, no state dirs
    const roots = resolveRoots({ home, cwd: join(home, 'no-marker') });
    expect(roots.projects).toEqual([]);
    expect(roots.homeProject).toBeNull();
  });

  it('flags projects nested beneath a .claude-bearing ancestor — info, home excluded (B8)', () => {
    const work = join(home, 'work');
    const nested = join(work, 'app');
    mkdirSync(join(work, '.claude'), { recursive: true });
    mkdirSync(nested, { recursive: true });
    mkdirSync(join(home, '.claude'), { recursive: true }); // home's .claude must NOT count
    const plain = join(home, 'plain-app');
    mkdirSync(plain, { recursive: true });
    writeSession(nested);
    writeSession(plain);
    const logger = makeLogger({ clock: () => 't' });
    const roots = resolveRoots({ home, cwd: join(home, 'no-marker'), logger });

    expect([...roots.projects].sort()).toEqual([nested, plain].sort());
    const diags = logger.recent().filter((d) => d.code === 'NESTED_PROJECT');
    const nestedDiag = diags.find((d) => d.path === nested);
    expect(nestedDiag?.severity).toBe('info');
    const ancestors = nestedDiag?.detail?.['ancestors'] as string[];
    expect(ancestors).toContain(work);
    // The home dir is the personal scope, never a "nested" ancestor. (Real
    // ancestors above the temp home may legitimately appear — assert only that
    // the temp home itself never does.)
    for (const d of diags) {
      expect(d.detail?.['ancestors']).not.toContain(resolve(home));
    }
  });

  it('case-duplicate paths keep the casing whose encoded state dir exists on disk', () => {
    const truecase = resolve(FIXTURE_PROJECT);
    const lower = truecase.toLowerCase();
    writeSession(truecase); // the state dir encodes the true case
    // On a case-insensitive FS the lowercased cwd merges and collapses onto the
    // true-cased survivor (its state dir exists); on a case-sensitive FS the
    // lowercased path has no marker, so it never merges — same survivor either way.
    const bothExist = existsSync(lower);
    const logger = makeLogger({ clock: () => 't' });
    const roots = resolveRoots({ home, cwd: lower, logger });
    expect(roots.projects).toEqual([truecase]);
    if (bothExist) {
      expect(logger.recent().map((d) => d.code)).toContain('CASE_DUPLICATE_PROJECT');
    }
  });
});
