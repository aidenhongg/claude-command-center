import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it, expect, afterAll } from 'vitest';
import { resolveRoots } from '../../src/server/harness/roots.js';
import { makeLogger } from '../../src/server/diagnostics/logger.js';
import { STATE, encodeProjectStateDir } from '../../src/shared/paths-spec.js';
import { FIXTURE_PROJECT, FIXTURE_PROJECT2 } from '../setup.js';

const home = mkdtempSync(join(tmpdir(), 'commandhub-roots-'));
afterAll(() => rmSync(home, { recursive: true, force: true }));

function writeClaudeJson(projects: string[]): void {
  const map: Record<string, unknown> = {};
  for (const p of projects) map[p] = {};
  writeFileSync(join(home, '.claude.json'), JSON.stringify({ projects: map }), 'utf8');
}

describe('resolveRoots (multi-project)', () => {
  it('keeps existing projects, skips stale keys, routes the home key to homeProject', () => {
    writeClaudeJson([FIXTURE_PROJECT, join(home, 'does-not-exist'), home]);
    const logger = makeLogger({ clock: () => 't' });
    const roots = resolveRoots({ home, cwd: home, logger });

    expect(roots.projects).toEqual([resolve(FIXTURE_PROJECT)]);
    expect(roots.currentProject).toBeNull();
    // B7: the home key's config tree stays skipped, but the project is recorded
    // so its state (memory, generated workflows) surfaces as a state-only tab.
    expect(roots.homeProject).toBe(resolve(home));
    const codes = logger.recent().map((d) => d.code);
    expect(codes).toContain('STALE_PROJECT');
    expect(codes).toContain('HOME_PROJECT_SKIPPED');
    expect(logger.recent().every((d) => d.severity === 'info')).toBe(true);
  });

  it('routes a cwd or --project at the home dir to homeProject, never a full project (B7)', () => {
    writeClaudeJson([]);
    mkdirSync(join(home, '.claude'), { recursive: true }); // every real home has the marker
    const viaCwd = resolveRoots({ home, cwd: home });
    expect(viaCwd.projects).toEqual([]);
    expect(viaCwd.homeProject).toBe(resolve(home));
    expect(viaCwd.currentProject).toBe(resolve(home));

    const viaFlag = resolveRoots({ home, cwd: join(home, 'no-marker'), project: home });
    expect(viaFlag.projects).toEqual([]);
    expect(viaFlag.homeProject).toBe(resolve(home));
    expect(viaFlag.currentProject).toBe(resolve(home));
    rmSync(join(home, '.claude'), { recursive: true, force: true });
  });

  it('merges a cwd with a project marker and marks it current', () => {
    writeClaudeJson([FIXTURE_PROJECT]);
    const roots = resolveRoots({ home, cwd: FIXTURE_PROJECT2 });
    expect(roots.projects.sort()).toEqual(
      [resolve(FIXTURE_PROJECT), resolve(FIXTURE_PROJECT2)].sort(),
    );
    expect(roots.currentProject).toBe(resolve(FIXTURE_PROJECT2));
  });

  it('an explicit --project always wins and is included', () => {
    writeClaudeJson([]);
    const roots = resolveRoots({ home, cwd: home, project: FIXTURE_PROJECT });
    expect(roots.currentProject).toBe(resolve(FIXTURE_PROJECT));
    expect(roots.projects).toContain(resolve(FIXTURE_PROJECT));
  });

  it('dedupes case-insensitively', () => {
    writeClaudeJson([FIXTURE_PROJECT, FIXTURE_PROJECT.toUpperCase()]);
    const roots = resolveRoots({ home, cwd: home });
    expect(roots.projects).toHaveLength(1);
  });

  it('tolerates a missing or malformed ~/.claude.json', () => {
    writeFileSync(join(home, '.claude.json'), '{ nope', 'utf8');
    const roots = resolveRoots({ home, cwd: home });
    expect(roots.projects).toEqual([]);
  });

  it('flags projects nested beneath a .claude-bearing ancestor — info, home excluded (B8)', () => {
    const work = join(home, 'work');
    const nested = join(work, 'app');
    mkdirSync(join(work, '.claude'), { recursive: true });
    mkdirSync(nested, { recursive: true });
    mkdirSync(join(home, '.claude'), { recursive: true }); // home's .claude must NOT count
    const plain = join(home, 'plain-app');
    mkdirSync(plain, { recursive: true });
    writeClaudeJson([nested, plain]);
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
    rmSync(work, { recursive: true, force: true });
    rmSync(plain, { recursive: true, force: true });
    rmSync(join(home, '.claude'), { recursive: true, force: true });
  });

  it('case-duplicate keys keep the casing whose encoded state dir exists on disk', () => {
    const truecase = resolve(FIXTURE_PROJECT);
    const lower = truecase.toLowerCase();
    mkdirSync(join(home, '.claude', STATE.projects, encodeProjectStateDir(truecase)), {
      recursive: true,
    });
    // Both key orders must converge on the true-cased survivor. On a
    // case-sensitive FS the lowercased variant is stale-skipped instead, which
    // converges to the same survivor without the duplicate diagnostic.
    const bothExist = existsSync(lower);
    for (const keys of [
      [lower, truecase],
      [truecase, lower],
    ]) {
      writeClaudeJson(keys);
      const logger = makeLogger({ clock: () => 't' });
      // cwd must stay marker-less: this test created home/.claude itself.
      const roots = resolveRoots({ home, cwd: join(home, 'no-marker'), logger });
      expect(roots.projects).toEqual([truecase]);
      if (bothExist) {
        expect(logger.recent().map((d) => d.code)).toContain('CASE_DUPLICATE_PROJECT');
      }
    }
    rmSync(join(home, '.claude'), { recursive: true, force: true });
  });
});
