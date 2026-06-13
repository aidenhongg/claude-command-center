/**
 * Test harness: build Roots pointing at the static fixtures, with a dynamically
 * generated ~/.claude.json (its `projects` keys must be the absolute fixture
 * project paths) and a temp app dir for backups. The per-project state dir
 * (`home/.claude/projects/<encoded>/{memory,workflows}`) is seeded here too —
 * its name encodes the machine-dependent absolute project path, so it cannot be
 * a static fixture (created exclusively, never overwritten; gitignored).
 * `fallbackCount` is used as the token counter for deterministic assertions.
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Roots } from '../src/shared/types.js';
import { encodeProjectStateDir, STATE } from '../src/shared/paths-spec.js';
import { makeContext, type ServerContext } from '../src/server/context.js';
import { makeLogger, type Logger } from '../src/server/diagnostics/logger.js';
import { fallbackCount } from '../src/server/tokens/estimator.js';

const FIXTURES = fileURLToPath(new URL('./fixtures', import.meta.url));
export const FIXTURE_HOME = join(FIXTURES, 'home');
export const FIXTURE_PROJECT = join(FIXTURES, 'project');
export const FIXTURE_PROJECT2 = join(FIXTURES, 'project2');
export const FIXTURE_MANAGED = join(FIXTURES, 'managed');

export interface TestEnv {
  roots: Roots;
  ctx: ServerContext;
  logger: Logger;
  tmp: string;
  cleanup: () => void;
}

function claudeJsonContent(projects: string[]): Record<string, unknown> {
  const map: Record<string, unknown> = {};
  for (const p of projects) {
    map[resolve(p)] =
      resolve(p) === resolve(FIXTURE_PROJECT)
        ? {
            mcpServers: {
              'local-db': {
                command: 'node',
                args: ['db.js'],
                env: { DB_TOKEN: 'sk-ant-localsecret1234567' },
              },
            },
          }
        : {};
  }
  return {
    mcpServers: { 'personal-fetch': { command: 'npx', args: ['-y', 'fetch-mcp'] } },
    projects: map,
  };
}

/** Create-if-absent (exclusive flag) so parallel test files never truncate. */
function seedFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(path, content, { flag: 'wx' });
  } catch {
    /* already seeded by another test file */
  }
}

/**
 * Seed the marketplace registry — its `installLocation` is a machine-dependent
 * absolute path into the static marketplace-clone fixture, so (like the state
 * dir) it cannot be a static fixture itself (gitignored).
 */
function seedKnownMarketplaces(): void {
  const registry = {
    'test-market': {
      source: { source: 'github', repo: 'fixture/test-market' },
      installLocation: join(FIXTURE_HOME, '.claude', 'plugins', 'marketplaces', 'test-market'),
      lastUpdated: '2026-01-01T00:00:00.000Z',
    },
  };
  seedFile(
    join(FIXTURE_HOME, '.claude', 'plugins', 'known_marketplaces.json'),
    JSON.stringify(registry, null, 2),
  );
}

/** Seed FIXTURE_PROJECT's state dir: auto-memory + a generated workflow script. */
function seedProjectState(): void {
  const stateDir = join(
    FIXTURE_HOME,
    '.claude',
    STATE.projects,
    encodeProjectStateDir(resolve(FIXTURE_PROJECT)),
  );
  seedFile(
    join(stateDir, STATE.memory, 'MEMORY.md'),
    '- [Architecture](architecture.md) — system overview\n',
  );
  seedFile(
    join(stateDir, STATE.memory, 'architecture.md'),
    '---\nname: architecture\ndescription: System overview\n---\n\nThe system has two halves.\n',
  );
  seedFile(
    join(stateDir, STATE.workflows, 'gen-run.mjs'),
    "export const meta = {\n  name: 'gen-run',\n  description: 'Generated run script',\n  phases: [{ title: 'Scan' }],\n};\n",
  );
}

/** Seed the home-as-project state dir (memory + generated workflow; ERRORS B7). */
function seedHomeState(homePath: string): void {
  const stateDir = join(FIXTURE_HOME, '.claude', STATE.projects, encodeProjectStateDir(homePath));
  seedFile(
    join(stateDir, STATE.memory, 'MEMORY.md'),
    '- [Home note](home-note.md) — machine-wide context\n',
  );
  seedFile(
    join(stateDir, STATE.workflows, 'home-run.mjs'),
    "export const meta = {\n  name: 'home-run',\n  description: 'Home generated run script',\n};\n",
  );
}

export function makeTestEnv(
  opts: {
    devMode?: boolean;
    projects?: string[];
    current?: string | null;
    /** Home-as-project (B7): kept out of `projects`, but its state is scanned. */
    homeProject?: string;
  } = {},
): TestEnv {
  seedProjectState();
  seedKnownMarketplaces();
  const tmp = mkdtempSync(join(tmpdir(), 'commandhub-test-'));
  const projects = (opts.projects ?? [FIXTURE_PROJECT, FIXTURE_PROJECT2]).map((p) => resolve(p));
  const currentProject = opts.current === undefined ? resolve(FIXTURE_PROJECT) : opts.current;
  const homeProject = opts.homeProject ? resolve(opts.homeProject) : null;
  if (homeProject) seedHomeState(homeProject);
  const claudeJson = join(tmp, '.claude.json');
  // The home key is listed in ~/.claude.json like reality; the resolver routes
  // it to homeProject instead of projects.
  const claudeJsonKeys = homeProject ? [...projects, homeProject] : projects;
  writeFileSync(claudeJson, JSON.stringify(claudeJsonContent(claudeJsonKeys)), 'utf8');

  const roots: Roots = {
    personal: join(FIXTURE_HOME, '.claude'),
    claudeJson,
    appHome: join(tmp, 'commandhub'),
    projects,
    homeProject,
    currentProject,
    managed: FIXTURE_MANAGED,
  };
  const logger = makeLogger({ clock: () => '2026-01-01T00:00:00.000Z' });
  const ctx = makeContext({
    roots,
    token: 'test-token',
    logger,
    count: fallbackCount,
    devMode: opts.devMode ?? false,
  });
  return { roots, ctx, logger, tmp, cleanup: () => rmSync(tmp, { recursive: true, force: true }) };
}
