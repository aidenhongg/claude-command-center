import { resolve } from 'node:path';
import { describe, it, expect, afterAll } from 'vitest';
import { scan, type ScanResult } from '../../src/server/harness/scan.js';
import { tagCollisions } from '../../src/server/harness/passes/collisions.js';
import { flagOverBudget } from '../../src/server/harness/passes/tokens.js';
import { buildBudget, startupContribution } from '../../src/shared/budget.js';
import type { HarnessItem } from '../../src/shared/types.js';
import { SECRET_MASK } from '../../src/shared/constants.js';
import { makeTestEnv, FIXTURE_PROJECT, FIXTURE_PROJECT2 } from '../setup.js';

const env = makeTestEnv();
afterAll(() => env.cleanup());

const P1 = resolve(FIXTURE_PROJECT);
const P2 = resolve(FIXTURE_PROJECT2);

let cached: ScanResult | null = null;
async function getScan(): Promise<ScanResult> {
  if (!cached) {
    cached = await scan({ roots: env.roots, logger: env.logger, countTokens: env.ctx.countTokens });
  }
  return cached;
}

function rawItem(over: Partial<HarnessItem>): HarnessItem {
  return {
    id: 'id',
    module: 'skill',
    name: 'x',
    authorship: 'user',
    scope: 'personal',
    projectPath: null,
    source: 'personal',
    filePath: '/x',
    editable: true,
    tokens: 0,
    alwaysLoaded: false,
    meta: {},
    flags: [],
    ...over,
  };
}

describe('collisions pass (same-session definition)', () => {
  it('personal collides with each project, but projectA never collides with projectB', () => {
    const personal = rawItem({ id: 'a', scope: 'personal', projectPath: null });
    const p1 = rawItem({ id: 'b', scope: 'project', projectPath: P1 });
    const p2 = rawItem({ id: 'c', scope: 'project', projectPath: P2 });
    tagCollisions([personal, p1, p2], [P1, P2]);

    expect(personal.collisions).toEqual(
      expect.arrayContaining([
        { scope: 'project', projectPath: P1 },
        { scope: 'project', projectPath: P2 },
      ]),
    );
    expect(p1.collisions).toEqual([{ scope: 'personal', projectPath: null }]);
    expect(p2.collisions).toEqual([{ scope: 'personal', projectPath: null }]);
    expect(p1.flags.some((f) => f.kind === 'name-collision')).toBe(true);
  });

  it('two items bound to different projects alone do not collide', () => {
    const p1 = rawItem({ id: 'b', scope: 'project', projectPath: P1 });
    const p2 = rawItem({ id: 'c', scope: 'project', projectPath: P2 });
    tagCollisions([p1, p2], [P1, P2]);
    expect(p1.collisions).toBeUndefined();
    expect(p2.collisions).toBeUndefined();
  });

  it('unbound items (personal vs plugin) collide even with no project', () => {
    const personal = rawItem({ id: 'a' });
    const plugin = rawItem({ id: 'b', authorship: 'plugin', scope: null, source: 'gstack' });
    tagCollisions([personal, plugin], []);
    expect(personal.collisions).toEqual([{ scope: null, projectPath: null }]);
  });

  it('excludes additive modules (context, memory, setting, hook)', () => {
    for (const module of ['context', 'memory', 'setting', 'hook'] as const) {
      const a = rawItem({ id: 'a', module, name: 'same-name' });
      const b = rawItem({ id: 'b', module, name: 'same-name', projectPath: P1 });
      tagCollisions([a, b], [P1]);
      expect(a.flags.length, module).toBe(0);
      expect(a.collisions, module).toBeUndefined();
    }
  });
});

describe('disabled pass (integration over fixtures)', () => {
  it("marks the project-local skillOverrides 'off' as a local toggle", async () => {
    const { items } = await getScan();
    const personalReview = items.find(
      (i) => i.module === 'skill' && i.name === 'review' && i.scope === 'personal',
    );
    expect(personalReview?.disabled?.[P1]).toEqual({ kind: 'local-toggle' });
    expect(personalReview?.disabled?.[P2]).toBeUndefined();
  });

  it('marks a disable from any other settings file as other-config, naming it', async () => {
    const { items } = await getScan();
    const deploy = items.find((i) => i.module === 'command' && i.name === 'deploy');
    expect(deploy?.disabled?.[P1]?.kind).toBe('other-config');
    expect(deploy?.disabled?.[P1]?.source).toContain('settings.json');
    expect(deploy?.disabled?.[P2]?.kind).toBe('other-config');
  });

  it('covers Agent() and bare tool deny rules', async () => {
    const { items } = await getScan();
    const helper = items.find((i) => i.module === 'subagent' && i.name === 'helper');
    const webFetch = items.find((i) => i.module === 'tool' && i.name === 'WebFetch');
    expect(helper?.disabled?.[P1]).toEqual({ kind: 'local-toggle' });
    expect(webFetch?.disabled?.[P1]).toEqual({ kind: 'local-toggle' });
    expect(webFetch?.disabled?.[P2]).toBeUndefined();
  });

  it("a project's own items only carry their own project's state", async () => {
    const { items } = await getScan();
    const p2Review = items.find((i) => i.module === 'skill' && i.projectPath === P2);
    expect(p2Review?.disabled).toBeUndefined();
  });
});

describe('over-budget pass', () => {
  it('flags large always-loaded items only', () => {
    const big = rawItem({ module: 'context', alwaysLoaded: true, tokens: 5000 });
    const small = rawItem({ module: 'context', alwaysLoaded: true, tokens: 10 });
    const lazy = rawItem({ module: 'context', alwaysLoaded: false, tokens: 9000 });
    flagOverBudget([big, small, lazy]);
    expect(big.flags.some((f) => f.kind === 'over-budget')).toBe(true);
    expect(small.flags.some((f) => f.kind === 'over-budget')).toBe(false);
    expect(lazy.flags.some((f) => f.kind === 'over-budget')).toBe(false);
  });
});

describe('budget (shared, per-view inputs)', () => {
  it('sums always-loaded contributions including a coarse MCP overhead', async () => {
    const { items } = await getScan();
    const budget = buildBudget(items);
    expect(budget.total).toBeGreaterThan(0);
    expect(budget.thresholds.warning).toBe(2000);
    expect(budget.contributors.some((c) => c.module === 'mcp')).toBe(true);
    expect(budget.contributors.some((c) => c.module === 'memory')).toBe(true); // MEMORY.md
  });

  it('a narrower item set yields a narrower budget (per-view arithmetic)', async () => {
    const { items } = await getScan();
    const personalOnly = buildBudget(items.filter((i) => i.scope === 'personal'));
    const all = buildBudget(items);
    expect(personalOnly.total).toBeLessThan(all.total);
  });

  it('an item with the desc/body split contributes its description only (ERRORS B13)', () => {
    // Property-driven, not module-keyed: a command (or skill) with a huge body
    // contributes only the always-loaded description portion.
    const command = rawItem({
      module: 'command',
      alwaysLoaded: true,
      tokens: 900,
      descriptionTokens: 12,
      bodyTokens: 888,
    });
    expect(startupContribution(command)).toBe(12);
    // No split → the whole file is the always-loaded portion (context, memory).
    const context = rawItem({ module: 'context', alwaysLoaded: true, tokens: 900 });
    expect(startupContribution(context)).toBe(900);
  });

  it('command descriptions appear in the budget contributors (ERRORS B13)', async () => {
    const { items } = await getScan();
    const budget = buildBudget(items);
    const deploy = budget.contributors.find((c) => c.module === 'command' && c.label === 'deploy');
    expect(deploy).toBeTruthy();
    const deployItem = items.find((i) => i.module === 'command' && i.name === 'deploy');
    expect(deploy?.tokens).toBe(deployItem?.descriptionTokens);
  });
});

describe('flags (integration)', () => {
  it('flags the risky hook command as a security concern', async () => {
    const { items } = await getScan();
    const risky = items.find(
      (i) => i.module === 'hook' && String(i.meta['command']).includes('curl'),
    );
    expect(risky?.flags.some((f) => f.kind === 'security' && f.severity === 'danger')).toBe(true);
  });
});

describe('redact (integration)', () => {
  it('masks secret env values in list-view meta but keeps structure', async () => {
    const { items } = await getScan();
    const proj = items.find((i) => i.module === 'mcp' && i.name === 'proj-server');
    const envMeta = proj?.meta['env'] as { API_KEY?: string } | undefined;
    expect(envMeta?.API_KEY).toBe(SECRET_MASK);
  });
});
