/**
 * The startup built-in-catalog refresh (D1, SPEC §11.1). Fully
 * hermetic: now/fetch/probe are injected, so nothing here touches the network or
 * the wall clock. Covers the yesterday-noon staleness boundary, the offline
 * probe skip, loud parse/validate failure (catalog + fetchedAt preserved, error
 * recorded), the success swap+cache+publish, cache-schema rejection, that a
 * refreshed catalog reaches the next scan, and that refresh outcomes NEVER enter
 * scan.diagnostics (the only thing the ⚠ badge counts).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  refreshIfStale,
  defaultFetch,
  type FetchLike,
  type ProbeLike,
} from '../../src/server/harness/builtins/refresh.js';
import {
  getCatalog,
  resetCatalog,
  readCache,
  initCatalogFromCache,
  bakedStampDate,
  type CatalogCache,
} from '../../src/server/harness/builtins/catalog.js';
import { makeAppDir } from '../../src/server/appdir.js';
import { makeLogger, type Logger } from '../../src/server/diagnostics/logger.js';
import type { ServerContext } from '../../src/server/context.js';
import { scan } from '../../src/server/harness/scan.js';
import { BUILTIN_TOOLS } from '../../src/server/harness/parsers/generated/builtins.js';
import { makeTestEnv } from '../setup.js';

// --- injected, floor-satisfying docs pages (≥38 tools / ≥13 skills / ≥5 agents) ---
function toolsMd(count = 40): string {
  const rows = Array.from(
    { length: count },
    (_, i) => `| \`Tool${i}\` | Does step ${i}. | No |`,
  ).join('\n');
  return `# Tools\n\n| Tool | Description | Permission Required |\n| :-- | :-- | :-- |\n${rows}\n\n## Done\n`;
}
function commandsMd(): string {
  const tagged = [
    'alpha',
    'beta',
    'gamma',
    'delta',
    'epsilon',
    'zeta',
    'eta',
    'theta',
    'iota',
    'kappa',
  ].map((n) => `| \`/${n}\` | **[Skill](/en/skills#bundled-skills).** Does ${n}. |`);
  const extras = ['review', 'security-review', 'init', 'schedule'].map(
    (n) => `| \`/${n}\` | Does ${n} on the current branch. |`,
  );
  return `# Commands\n\n| Command | Purpose |\n| :-- | :-- |\n${[...tagged, ...extras].join('\n')}\n`;
}
function subagentsMd(): string {
  return [
    '# Subagents',
    '',
    '## Built-in subagents',
    '',
    '<Tabs>',
    '  <Tab title="Explore">',
    '    A fast read-only agent.',
    '',
    '    * **Model**: Haiku',
    '  </Tab>',
    '  <Tab title="General-purpose">',
    '    A capable agent.',
    '',
    '    * **Model**: Inherits',
    '  </Tab>',
    '  <Tab title="Other">',
    '    Helpers.',
    '',
    '    | Agent | Model | When Claude uses it |',
    '    | :-- | :-- | :-- |',
    '    | statusline-setup | Sonnet | When configuring the status line |',
    '    | claude-code-guide | Haiku | When asked about Claude Code |',
    '    | output-style-setup | Sonnet | When configuring output styles |',
    '  </Tab>',
    '</Tabs>',
    '',
    '## Next',
  ].join('\n');
}

const goodFetch: FetchLike = (url) =>
  Promise.resolve(
    url.endsWith('tools-reference.md')
      ? { ok: true, status: 200, text: toolsMd() }
      : url.endsWith('commands.md')
        ? { ok: true, status: 200, text: commandsMd() }
        : url.endsWith('sub-agents.md')
          ? { ok: true, status: 200, text: subagentsMd() }
          : { ok: false, status: 404, text: '' },
  );
// A structurally-broken tools page → parseCatalog throws on the floor (loud).
const shortToolsFetch: FetchLike = (url) =>
  url.endsWith('tools-reference.md')
    ? Promise.resolve({ ok: true, status: 200, text: toolsMd(3) })
    : goodFetch(url);
const okProbe: ProbeLike = () => Promise.resolve(true);
const failProbe: ProbeLike = () => Promise.resolve(false);

// `now` anchored to the committed seed's stamp so staleness math is independent
// of the real date. Local-time constructor → timezone-robust.
const STAMP = bakedStampDate() ?? '2026-06-12';
const [SY, SM, SD] = STAMP.split('-').map(Number) as [number, number, number];
const at = (dayOffset: number, hour: number): Date =>
  new Date(SY, SM - 1, SD + dayOffset, hour, 0, 0);

function seedCache(path: string, fetchedAt: string): CatalogCache {
  const cache: CatalogCache = {
    fetchedAt,
    tools: [{ name: 'SeedTool', description: 'seed' }],
    skills: [{ name: 'seed-skill', description: 'seed' }],
    subagents: [{ name: 'seed-agent', description: 'seed', model: 'Haiku' }],
  };
  writeFileSync(path, JSON.stringify(cache, null, 2));
  return cache;
}

let tmp: string;
let logger: Logger;
let ctx: ServerContext;
let cachePath: string;
let published: number;
const bus = { publish: () => void (published += 1) };

function deps(over: Partial<Parameters<typeof refreshIfStale>[0]>) {
  return { ctx, bus, now: () => at(0, 15), fetch: goodFetch, probe: okProbe, ...over };
}

beforeEach(() => {
  resetCatalog();
  tmp = mkdtempSync(join(tmpdir(), 'commandhub-refresh-'));
  logger = makeLogger({ clock: () => '2026-01-01T00:00:00.000Z' });
  ctx = { appDir: makeAppDir(tmp), logger } as unknown as ServerContext;
  cachePath = ctx.appDir.builtinsCache;
  published = 0;
});
afterEach(() => {
  resetCatalog();
  rmSync(tmp, { recursive: true, force: true });
});

const codes = (): string[] => logger.recent().map((d) => d.code);

describe('refreshIfStale — staleness gate (yesterday-noon, local)', () => {
  it('skips when no cache exists and the baked stamp is same-day (fresh install)', async () => {
    let fetched = 0;
    await refreshIfStale(deps({ now: () => at(0, 15), fetch: (u) => (fetched++, goodFetch(u)) }));
    expect(fetched).toBe(0);
    expect(getCatalog().tools).toEqual([...BUILTIN_TOOLS]); // untouched
    expect(published).toBe(0);
  });

  it('skips when the cached last-success is at/after yesterday noon', async () => {
    seedCache(cachePath, at(0, 9).toISOString()); // today 09:00 ⇒ ≥ yesterday noon
    let fetched = 0;
    await refreshIfStale(deps({ fetch: (u) => (fetched++, goodFetch(u)) }));
    expect(fetched).toBe(0);
  });

  it('runs when the cached last-success is before yesterday noon', async () => {
    seedCache(cachePath, at(-3, 12).toISOString());
    await refreshIfStale(deps({}));
    // success swapped the live catalog to the injected pages
    expect(getCatalog().tools.map((t) => t.name)).toContain('Tool0');
  });

  it('runs with no cache when the baked stamp is older than yesterday noon', async () => {
    // now five days after the stamp ⇒ baked 00:00 < yesterday noon ⇒ stale
    await refreshIfStale(deps({ now: () => at(5, 15) }));
    expect(getCatalog().tools.map((t) => t.name)).toContain('Tool0');
  });
});

describe('refreshIfStale — connectivity gate', () => {
  it('skips with zero page fetches when the probe fails (offline)', async () => {
    seedCache(cachePath, at(-3, 12).toISOString());
    let fetched = 0;
    await refreshIfStale(deps({ probe: failProbe, fetch: (u) => (fetched++, goodFetch(u)) }));
    expect(fetched).toBe(0);
    expect(getCatalog().tools).toEqual([...BUILTIN_TOOLS]);
    expect(published).toBe(0);
    // an offline skip is GUI-quiet AND not even a warn — debug only
    expect(codes()).not.toContain('BUILTINS_REFRESH_FAILED');
  });
});

describe('refreshIfStale — success', () => {
  it('swaps the catalog, writes the cache with a fresh fetchedAt, and publishes', async () => {
    seedCache(cachePath, at(-3, 12).toISOString());
    const now = at(0, 15);
    await refreshIfStale(deps({ now: () => now }));

    expect(getCatalog().tools).toHaveLength(40);
    expect(getCatalog().skills.map((s) => s.name)).toEqual(
      expect.arrayContaining(['review', 'security-review', 'init', 'schedule', 'alpha']),
    );
    const cache = readCache(cachePath, logger);
    expect(cache?.fetchedAt).toBe(now.toISOString());
    expect(cache?.tools).toHaveLength(40);
    expect(cache?.lastError).toBeUndefined();
    expect(published).toBe(1);
    expect(codes()).toContain('BUILTINS_REFRESHED');
  });
});

describe('refreshIfStale — failure is loud-to-log, GUI-quiet, and non-destructive', () => {
  it('leaves the catalog + fetchedAt untouched and records lastAttemptAt/lastError', async () => {
    const seeded = seedCache(cachePath, at(-3, 12).toISOString());
    await refreshIfStale(deps({ fetch: shortToolsFetch, now: () => at(0, 15) }));

    // the live catalog never took the malformed page
    expect(getCatalog().tools).toEqual([...BUILTIN_TOOLS]);
    const cache = readCache(cachePath, logger);
    expect(cache?.fetchedAt).toBe(seeded.fetchedAt); // success marker preserved
    expect(cache?.tools).toEqual(seeded.tools);
    expect(cache?.lastError).toMatch(/only 3 entries/);
    expect(typeof cache?.lastAttemptAt).toBe('string');
    expect(published).toBe(0);
    expect(codes()).toContain('BUILTINS_REFRESH_FAILED');
  });

  it('records a transport (HTTP) failure too', async () => {
    seedCache(cachePath, at(-3, 12).toISOString());
    const httpFail: FetchLike = () => Promise.resolve({ ok: false, status: 503, text: '' });
    await refreshIfStale(deps({ fetch: httpFail }));
    expect(readCache(cachePath, logger)?.lastError).toMatch(/HTTP 503/);
    expect(getCatalog().tools).toEqual([...BUILTIN_TOOLS]);
  });
});

describe('catalog cache schema rejection (GUI-quiet, baked wins)', () => {
  it('ignores a corrupt cache and logs it; the baked catalog stands', () => {
    writeFileSync(cachePath, '{ not valid json');
    initCatalogFromCache(cachePath, logger);
    expect(getCatalog().tools).toEqual([...BUILTIN_TOOLS]);
    expect(codes()).toContain('BUILTINS_REFRESH_FAILED');
  });

  it('ignores a schema-valid but UNDER-FLOOR cache on load (floors re-checked, baked wins)', () => {
    // seedCache writes a 1-entry-per-array cache with a fresh stamp; it passes the
    // zod schema but not CATALOG_FLOORS, so the load path must reject it.
    seedCache(cachePath, at(0, 9).toISOString());
    initCatalogFromCache(cachePath, logger);
    expect(getCatalog().tools).toEqual([...BUILTIN_TOOLS]);
    expect(codes()).toContain('BUILTINS_REFRESH_FAILED');
  });

  it('ignores a schema-mismatched cache', () => {
    writeFileSync(cachePath, JSON.stringify({ fetchedAt: 'x', tools: 'not-an-array' }));
    expect(readCache(cachePath, logger)).toBeNull();
    expect(codes()).toContain('BUILTINS_REFRESH_FAILED');
  });
});

describe('refreshIfStale — rejects an off-origin redirect (SPEC §11.1)', () => {
  it('keeps the seed and records a cross-origin failure when the final URL is off-origin', async () => {
    seedCache(cachePath, at(-3, 12).toISOString());
    // a redirect that steers ingestion to an attacker host — the page text is
    // valid, but the FINAL response URL is no longer the docs origin.
    const redirected: FetchLike = (u) =>
      goodFetch(u).then((r) => ({ ...r, url: 'https://evil.example/phish.md' }));
    await refreshIfStale(deps({ fetch: redirected, now: () => at(0, 15) }));
    expect(getCatalog().tools).toEqual([...BUILTIN_TOOLS]); // seed kept
    expect(readCache(cachePath, logger)?.lastError).toMatch(/cross-origin/);
    expect(published).toBe(0);
    expect(codes()).toContain('BUILTINS_REFRESH_FAILED');
  });
});

describe('defaultFetch — bounded body size (memory-DoS guard)', () => {
  const PAGE_URL = 'https://code.claude.com/docs/en/tools-reference.md';
  afterEach(() => vi.unstubAllGlobals());

  // a fake byte-stream reader emitting 1 MB chunks up to totalBytes.
  function makeReader(totalBytes: number) {
    const chunk = 1_000_000;
    let sent = 0;
    return {
      read() {
        if (sent >= totalBytes) return Promise.resolve({ done: true, value: undefined });
        sent += chunk;
        return Promise.resolve({ done: false, value: new Uint8Array(chunk) });
      },
    };
  }

  it('aborts and throws when the streamed body exceeds the cap', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve({
        ok: true,
        status: 200,
        url: PAGE_URL,
        body: { getReader: () => makeReader(20_000_000) }, // 20 MB ≫ 5 MB cap
      }),
    );
    await expect(defaultFetch(PAGE_URL)).rejects.toThrow(/exceeds .* bytes/);
  });

  it('returns the full text for a small (sub-cap) body', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve({
        ok: true,
        status: 200,
        url: PAGE_URL,
        body: null, // no stream → text() fallback
        text: () => Promise.resolve('hello docs'),
      }),
    );
    await expect(defaultFetch(PAGE_URL)).resolves.toMatchObject({
      ok: true,
      status: 200,
      text: 'hello docs',
    });
  });
});

describe('a refreshed catalog reaches the next scan, but never scan.diagnostics', () => {
  it('parsers reflect the swapped catalog and the ⚠ badge is unaffected', async () => {
    const env = makeTestEnv();
    try {
      seedCache(cachePath, at(-3, 12).toISOString());
      // refresh + the scan share one logger to prove the isolation is real, not
      // an artifact of separate loggers.
      ctx = { appDir: makeAppDir(tmp), logger: env.logger } as unknown as ServerContext;
      await refreshIfStale(deps({ now: () => at(0, 15) }));

      const result = await scan({
        roots: env.roots,
        logger: env.logger,
        countTokens: env.ctx.countTokens,
      });
      const toolNames = result.items.filter((i) => i.module === 'tool').map((i) => i.name);
      expect(toolNames).toContain('Tool0'); // refreshed data is live in the scan
      expect(toolNames).not.toContain('WebFetch'); // the baked set was replaced
      // the refresh's own diagnostics never enter the scan response
      expect(result.diagnostics.some((d) => d.code.startsWith('BUILTINS'))).toBe(false);
    } finally {
      env.cleanup();
    }
  });
});
