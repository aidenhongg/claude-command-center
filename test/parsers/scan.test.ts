import { join, resolve } from 'node:path';
import { describe, it, expect, afterAll } from 'vitest';
import { scan, type ScanResult } from '../../src/server/harness/scan.js';
import { assertWritable } from '../../src/server/security/allowlist.js';
import type { HarnessItem, Module } from '../../src/shared/types.js';
import { makeTestEnv, FIXTURE_HOME, FIXTURE_PROJECT, FIXTURE_PROJECT2 } from '../setup.js';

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
const byModule = (items: HarnessItem[], m: Module): HarnessItem[] =>
  items.filter((i) => i.module === m);

describe('scan', () => {
  it('lists every known project, marking the current one', async () => {
    const { projects } = await getScan();
    expect(projects.map((p) => p.path).sort()).toEqual([P1, P2].sort());
    expect(projects.find((p) => p.path === P1)?.isCurrent).toBe(true);
    expect(projects.find((p) => p.path === P2)?.isCurrent).toBe(false);
  });

  it('stamps the ⚙/✓ settings file pairs per tab (server-computed paths)', async () => {
    const { projects, personalSettingsFiles } = await getScan();
    expect(personalSettingsFiles).toEqual({
      settings: join(env.roots.personal, 'settings.json'),
      settingsLocal: join(env.roots.personal, 'settings.local.json'),
    });
    expect(projects.find((p) => p.path === P1)?.settingsFiles).toEqual({
      settings: join(P1, '.claude', 'settings.json'),
      settingsLocal: join(P1, '.claude', 'settings.local.json'),
    });
  });

  it('finds skills across personal + both projects + plugin, with the new triple', async () => {
    const skills = byModule((await getScan()).items, 'skill');
    const personal = skills.find((s) => s.name === 'review' && s.scope === 'personal');
    const p1 = skills.find((s) => s.name === 'review' && s.projectPath === P1);
    const p2 = skills.find((s) => s.name === 'review' && s.projectPath === P2);
    const plugin = skills.find((s) => s.name === 'browse');
    expect(personal).toMatchObject({ authorship: 'user', scope: 'personal', projectPath: null });
    expect(p1).toMatchObject({ authorship: 'user', scope: 'project' });
    expect(p2).toMatchObject({ authorship: 'user', scope: 'project' });
    expect(plugin).toMatchObject({
      authorship: 'plugin',
      scope: null,
      projectPath: null,
      source: 'gstack',
      editable: false,
    });
    expect(skills.some((s) => s.flags.some((f) => f.kind === 'parse-error'))).toBe(true);
  });

  it('keys a skill by its directory name; a differing frontmatter name is metadata', async () => {
    // Real Claude Code ignores frontmatter `name:` for identity (session list and
    // skillOverrides both use the dir name — verified live 2026-06-10).
    const skills = byModule((await getScan()).items, 'skill');
    expect(skills.some((s) => s.name === 'totally-different-name')).toBe(false);
    const item = skills.find((s) => s.name === 'mismatched-name');
    expect(item?.meta['frontmatterName']).toBe('totally-different-name');
  });

  it('discovers skills one level deep only — nested SKILL.md files are assets', async () => {
    const { items, diagnostics } = await getScan();
    const skills = byModule(items, 'skill');
    expect(skills.filter((s) => s.name === 'vendored')).toHaveLength(1);
    expect(skills.some((s) => s.name === 'vendored-inner-copy')).toBe(false);
    expect(diagnostics.some((d) => d.code === 'PARSE_ERROR' && d.path?.includes('.cursor'))).toBe(
      false,
    );
  });

  it('warns MISPLACED_SKILL for a skill nested too deep, with no item', async () => {
    const { items, diagnostics } = await getScan();
    expect(byModule(items, 'skill').some((s) => s.name === 'wrapper')).toBe(false);
    const misplaced = diagnostics.filter((d) => d.code === 'MISPLACED_SKILL');
    expect(misplaced).toHaveLength(1);
    expect(misplaced[0]?.path).toBe(join(FIXTURE_HOME, '.claude', 'skills', 'wrapper'));
  });

  it('skills carry two token numbers and are always-loaded', async () => {
    const review = byModule((await getScan()).items, 'skill').find(
      (s) => s.scope === 'personal' && s.name === 'review',
    );
    expect(review?.alwaysLoaded).toBe(true);
    expect(review?.descriptionTokens).toBeGreaterThan(0);
    expect(review?.bodyTokens).toBeGreaterThan(0);
  });

  it('namespaces commands by subdirectory', async () => {
    const names = byModule((await getScan()).items, 'command').map((c) => c.name);
    expect(names).toContain('deploy');
    expect(names).toContain('git:commit');
  });

  it('commands are always-loaded with the desc/body split, like skills (ERRORS B13)', async () => {
    const commands = byModule((await getScan()).items, 'command');
    // Frontmatter description: always-loaded portion > 0, body on-demand.
    const deploy = commands.find((c) => c.name === 'deploy');
    expect(deploy?.alwaysLoaded).toBe(true);
    expect(deploy?.descriptionTokens).toBeGreaterThan(0);
    expect(deploy?.bodyTokens).toBeGreaterThan(0);
    // Name-only (no frontmatter) still loads — split present, zero description.
    const bare = commands.find((c) => c.name === 'bare');
    expect(bare?.alwaysLoaded).toBe(true);
    expect(bare?.descriptionTokens).toBe(0);
    expect(bare?.bodyTokens).toBe(bare?.tokens);
  });

  it('tags saved workflows and extracts meta statically', async () => {
    const wf = byModule((await getScan()).items, 'workflow').find((w) => w.name === 'build');
    expect(wf).toMatchObject({ scope: 'personal', authorship: 'user' });
    expect(wf?.meta['description']).toBe('Build and verify the project');
    expect(wf?.meta['kind']).toBe('saved');
  });

  it('discovers GENERATED workflow run scripts under the project state dir (edit #1)', async () => {
    const wf = byModule((await getScan()).items, 'workflow').find((w) => w.name === 'gen-run');
    expect(wf).toMatchObject({
      authorship: 'user',
      scope: 'project',
      projectPath: P1,
      editable: true,
    });
    expect(wf?.meta['kind']).toBe('generated');
    expect(wf?.meta['description']).toBe('Generated run script');
  });

  it('discovers plugin workflows, plugin-authored and read-only', async () => {
    const wf = byModule((await getScan()).items, 'workflow').find((w) => w.name === 'qa');
    expect(wf).toMatchObject({ authorship: 'plugin', scope: null, source: 'gstack' });
    expect(wf?.editable).toBe(false);
  });

  it('lists built-in harness tools as anthropic-authored, file-less, read-only', async () => {
    const webFetch = byModule((await getScan()).items, 'tool').find((t) => t.name === 'WebFetch');
    expect(webFetch).toMatchObject({
      authorship: 'anthropic',
      scope: null,
      projectPath: null,
      editable: false,
      filePath: null,
      tokens: null,
      alwaysLoaded: false,
    });
  });

  it('tools catalog tracks the documented harness (generated from docs — ERRORS B3/B10/B11)', async () => {
    const names = new Set(byModule((await getScan()).items, 'tool').map((t) => t.name));
    for (const name of [
      'TaskCreate',
      'TaskGet',
      'TaskList',
      'TaskOutput',
      'TaskStop',
      'TaskUpdate',
      'EnterWorktree',
      'ExitWorktree',
      'PushNotification',
      'RemoteTrigger',
      'LSP', // docs-only addition the frozen list never had — proves generation is live
    ]) {
      expect(names.has(name), name).toBe(true);
    }
    // A deny toggle on a tool that no longer exists denies nothing real.
    expect(names.has('Task')).toBe(false);
    // B11: the docs tools table omits SendUserFile (binary-only); the catalog
    // must not advertise it — a deny toggle on it would write an inert entry.
    expect(names.has('SendUserFile')).toBe(false);
  });

  it('lists bundled skills and built-in subagents as anthropic, file-less, read-only (ERRORS B10)', async () => {
    const { items } = await getScan();
    const builtinShape = {
      authorship: 'anthropic',
      scope: null,
      projectPath: null,
      source: 'claude-code',
      editable: false,
      filePath: null,
      tokens: null,
      alwaysLoaded: false, // inventory row — deliberately outside the §7.2 budget
    };
    const codeReview = byModule(items, 'skill').find((s) => s.name === 'code-review');
    expect(codeReview).toMatchObject(builtinShape);
    expect(codeReview?.meta['description']).toBeTruthy();
    const explore = byModule(items, 'subagent').find((a) => a.name === 'Explore');
    expect(explore).toMatchObject(builtinShape);
    expect(explore?.meta['model']).toBeTruthy();
    expect(explore?.inactive).toBeUndefined();
    // The catalog carries the documented subagent name verbatim (the portable
    // source of truth); `Agent(<name>)` denies and collisions key on it.
    const agentNames = new Set(byModule(items, 'subagent').map((a) => a.name));
    expect(agentNames.has('claude-code-guide')).toBe(true);
    expect(agentNames.has('claude')).toBe(false);
  });

  it('tags the built-in vs user `review` skill collision (the B10 headline miss)', async () => {
    const skills = byModule((await getScan()).items, 'skill');
    const builtin = skills.find((s) => s.name === 'review' && s.authorship === 'anthropic');
    const personal = skills.find((s) => s.name === 'review' && s.scope === 'personal');
    // Both load in the same session (built-ins are unbound), so both tag.
    expect(personal?.collisions).toEqual(
      expect.arrayContaining([{ scope: null, projectPath: null }]),
    );
    expect(builtin?.collisions).toEqual(
      expect.arrayContaining([
        { scope: 'personal', projectPath: null },
        { scope: 'project', projectPath: P1 },
      ]),
    );
    expect(builtin?.flags.some((f) => f.kind === 'name-collision')).toBe(true);
  });

  it('reads MCP from every project + app state with correct placement and editability', async () => {
    const mcp = byModule((await getScan()).items, 'mcp');
    const proj = mcp.find((m) => m.name === 'proj-server');
    const personal = mcp.find((m) => m.name === 'personal-fetch');
    const local = mcp.find((m) => m.name === 'local-db');
    expect(proj).toMatchObject({ scope: 'project', projectPath: P1, editable: true });
    expect(personal).toMatchObject({ scope: 'personal', projectPath: null, editable: false });
    expect(local).toMatchObject({ scope: 'local', projectPath: P1, editable: false });
  });

  it("module 'context' holds CLAUDE.md + rules (renamed from memory)", async () => {
    const ctx = byModule((await getScan()).items, 'context');
    expect(ctx.find((m) => m.name === 'always')?.alwaysLoaded).toBe(true);
    expect(ctx.find((m) => m.name === 'scoped')?.alwaysLoaded).toBe(false);
    const personalClaude = ctx.find((m) => m.scope === 'personal' && m.name === 'CLAUDE.md');
    expect(personalClaude?.alwaysLoaded).toBe(true);
    // both projects' CLAUDE.md files are scanned, bound to their projects
    expect(ctx.some((m) => m.projectPath === P1 && m.name === 'CLAUDE.md')).toBe(true);
  });

  it('surfaces ancestor CLAUDE.md per project beneath it, with unique ids (ERRORS B2)', async () => {
    // Containment only: the parent walk reaches real directories above the repo,
    // so the full ancestor set is machine-dependent by design.
    const fixturesClaudeMd = join(resolve(FIXTURE_HOME), '..', 'CLAUDE.md');
    const ancestors = byModule((await getScan()).items, 'context').filter(
      (m) => m.scope === 'ancestor' && m.filePath === fixturesClaudeMd,
    );
    expect(ancestors.map((a) => a.projectPath).sort()).toEqual([P1, P2].sort());
    for (const a of ancestors) {
      expect(a).toMatchObject({
        authorship: 'user',
        alwaysLoaded: true,
        editable: true,
        name: 'fixtures/CLAUDE.md',
      });
    }
    // one file → one item per project: ids must stay distinct
    expect(new Set(ancestors.map((a) => a.id)).size).toBe(2);
  });

  it("module 'memory' holds per-project auto-memory: MEMORY.md always-loaded, topics not (edit #8)", async () => {
    const memory = byModule((await getScan()).items, 'memory');
    const index = memory.find((m) => m.name === 'MEMORY.md');
    const topic = memory.find((m) => m.name === 'architecture');
    expect(index).toMatchObject({
      scope: 'project',
      projectPath: P1,
      alwaysLoaded: true,
      editable: true,
    });
    expect(topic).toMatchObject({ projectPath: P1, alwaysLoaded: false, editable: true });
  });

  it('resolves present @imports and flags missing ones as broken-ref', async () => {
    const personalClaude = byModule((await getScan()).items, 'context').find(
      (m) => m.scope === 'personal' && m.name === 'CLAUDE.md',
    );
    expect(personalClaude?.flags.some((f) => f.kind === 'broken-ref')).toBe(true);
    expect(typeof personalClaude?.meta['importedTokens']).toBe('number');
  });

  it('flags invalid settings JSON as parse-error; managed is organization-authored RO', async () => {
    const settings = byModule((await getScan()).items, 'setting');
    expect(
      settings
        .find((s) => s.projectPath === P1 && s.name === 'settings.json')
        ?.flags.some((f) => f.kind === 'parse-error'),
    ).toBe(true);
    const managed = settings.find((s) => s.authorship === 'organization');
    expect(managed).toMatchObject({ scope: null, editable: false });
  });

  it('settings are whole-file items with retained meta — no sub-items (data-only)', async () => {
    const settings = byModule((await getScan()).items, 'setting');
    expect(settings.every((s) => s.id.endsWith('#') && s.filePath !== null)).toBe(true);
    const personalLocal = settings.find((s) => s.scope === 'local' && s.projectPath === null);
    expect(personalLocal?.name).toBe('settings.local.json');
    expect(personalLocal?.meta['permissions']).toBeTruthy();
    // the disabled pass and toggles depend on the retained mechanism fragments
    const personal = settings.find((s) => s.scope === 'personal');
    expect(personal?.meta['skillOverrides']).toEqual({ deploy: 'off' });
  });

  it('pulls hook items from settings files', async () => {
    expect(byModule((await getScan()).items, 'hook').length).toBeGreaterThanOrEqual(2);
  });

  it('does not embed the raw hook command in item.id (id is never redacted, SPEC §11.4)', async () => {
    // The fixture hook command is "echo running a tool"; the id must carry a
    // hash of it, not the verbatim text (a secret-bearing command would leak).
    const hooks = byModule((await getScan()).items, 'hook');
    const echo = hooks.find((h) => h.meta['command'] === 'echo running a tool');
    expect(echo).toBeDefined();
    expect(echo?.id).not.toContain('echo running a tool');
    expect(echo?.id).toContain('PreToolUse:Bash:');
  });

  it('records the plugin manifest item (read-only)', async () => {
    const plugins = byModule((await getScan()).items, 'plugin');
    expect(plugins.find((p) => p.name === 'gstack')).toBeTruthy();
    expect(plugins.every((p) => !p.editable && p.authorship === 'plugin')).toBe(true);
  });

  it('resolves enabledPlugins via known_marketplaces.json; clone presence ≠ installed (ERRORS B1)', async () => {
    const { items, diagnostics } = await getScan();
    const plugins = byModule(items, 'plugin');
    // enabled → resolved out of the marketplace clone, with provenance
    const enabled = plugins.find((p) => p.name === 'extra-tools');
    expect(enabled).toBeTruthy();
    expect(enabled?.meta['marketplace']).toBe('test-market');
    // its components flow through the normal plugin-root pipeline
    const skill = byModule(items, 'skill').find((s) => s.name === 'extra');
    expect(skill).toMatchObject({ authorship: 'plugin', source: 'extra-tools' });
    // in the catalog clone but not enabled (incl. explicit false) → not installed
    expect(plugins.some((p) => p.name === 'not-installed')).toBe(false);
    // legacy ~/.claude/plugins/cache layout still discovered as a fallback
    expect(plugins.find((p) => p.name === 'gstack')?.meta['marketplace']).toBeUndefined();
    // unresolvable enabled entries are logged, never silently dropped
    const unresolved = diagnostics.filter((d) => d.code === 'PLUGIN_UNRESOLVED');
    expect(unresolved.some((d) => d.message.includes('ghost@test-market'))).toBe(true);
    expect(unresolved.some((d) => d.message.includes('anything@unknown-market'))).toBe(true);
  });

  it('marks an undescribed subagent inactive — real sessions will not load it (ERRORS B6)', async () => {
    const agents = byModule((await getScan()).items, 'subagent');
    const undescribed = agents.find((a) => a.name === 'undescribed');
    expect(undescribed?.inactive).toContain('no description');
    expect(undescribed?.flags).toEqual([]); // valid file — inactive, not an error
    // A described agent carries no inactive reason.
    const helper = agents.find((a) => a.name === 'helper');
    expect(helper?.meta['description']).toBeTruthy();
    expect(helper?.inactive).toBeUndefined();
  });

  it('degrades safely: emits diagnostics without crashing', async () => {
    const { diagnostics, items } = await getScan();
    expect(items.length).toBeGreaterThan(0);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.some((d) => d.code === 'ENCODE_MISMATCH')).toBe(false);
  });
});

describe('scan with home-as-project (ERRORS B7)', () => {
  const HOME = resolve(FIXTURE_HOME);
  const homeEnv = makeTestEnv({ homeProject: FIXTURE_HOME });
  afterAll(() => homeEnv.cleanup());

  let cachedHome: ScanResult | null = null;
  async function getHomeScan(): Promise<ScanResult> {
    if (!cachedHome) {
      cachedHome = await scan({
        roots: homeEnv.roots,
        logger: homeEnv.logger,
        countTokens: homeEnv.ctx.countTokens,
      });
    }
    return cachedHome;
  }

  it('lists the home project as a normal tab marked stateOnly', async () => {
    const { projects } = await getHomeScan();
    const homeRef = projects.find((p) => p.path === HOME);
    expect(homeRef).toMatchObject({ name: 'home', isCurrent: false, stateOnly: true });
    // Its settings pair IS the personal pair — the files a home-cwd session reads.
    expect(homeRef?.settingsFiles).toEqual({
      settings: join(HOME, '.claude', 'settings.json'),
      settingsLocal: join(HOME, '.claude', 'settings.local.json'),
    });
    expect(projects.filter((p) => p.stateOnly)).toHaveLength(1);
  });

  it('emits the home project STATE — memory and generated workflows — bound to the home path', async () => {
    const { items } = await getHomeScan();
    const index = items.find((i) => i.module === 'memory' && i.projectPath === HOME);
    expect(index).toMatchObject({
      name: 'MEMORY.md',
      scope: 'project',
      alwaysLoaded: true,
      editable: true,
    });
    const generated = items.find((i) => i.module === 'workflow' && i.projectPath === HOME);
    expect(generated).toMatchObject({ name: 'home-run', scope: 'project', editable: true });
    expect(generated?.meta['kind']).toBe('generated');
  });

  it('still skips the home CONFIG tree — only state + home-ROOT files bind home (B7/B15)', async () => {
    const { items } = await getHomeScan();
    const homeBound = items.filter((i) => i.projectPath === HOME);
    expect(homeBound.length).toBeGreaterThan(0);
    // After B15 the home tab also carries its ROOT project files (context + mcp);
    // it must still never carry a component pulled from <home>/.claude.
    expect(
      homeBound.every((i) => ['memory', 'workflow', 'context', 'mcp'].includes(i.module)),
    ).toBe(true);
    expect(homeBound.some((i) => i.module === 'skill' || i.module === 'command')).toBe(false);
    // The personal corpus is unchanged: exactly one personal 'review' skill.
    const reviews = items.filter(
      (i) => i.module === 'skill' && i.name === 'review' && i.scope === 'personal',
    );
    expect(reviews).toHaveLength(1);
  });

  it('binds the home-ROOT CLAUDE.md / CLAUDE.local.md / .mcp.json to the home tab (B15/D4)', async () => {
    const { items } = await getHomeScan();
    const homeRootClaude = items.find(
      (i) => i.module === 'context' && i.filePath === join(HOME, 'CLAUDE.md'),
    );
    expect(homeRootClaude).toMatchObject({
      scope: 'project',
      projectPath: HOME,
      alwaysLoaded: true,
      editable: true,
    });
    const homeLocal = items.find(
      (i) => i.module === 'context' && i.filePath === join(HOME, 'CLAUDE.local.md'),
    );
    expect(homeLocal).toMatchObject({ scope: 'local', projectPath: HOME, editable: true });
    const homeMcp = items.find((i) => i.module === 'mcp' && i.name === 'home-root-mcp');
    expect(homeMcp).toMatchObject({ scope: 'project', projectPath: HOME, editable: true });
  });

  it('does NOT re-bind <home>/.claude/CLAUDE.md to the home tab — it stays personal (B15)', async () => {
    const { items } = await getHomeScan();
    const personalClaudeMd = join(HOME, '.claude', 'CLAUDE.md');
    const bindings = items.filter((i) => i.module === 'context' && i.filePath === personalClaudeMd);
    // Exactly one item, scope personal, never bound to the home project.
    expect(bindings).toHaveLength(1);
    expect(bindings[0]).toMatchObject({ scope: 'personal', projectPath: null });
  });

  it('the three home-ROOT files are write-allowlisted; other home-root files are not (B15)', () => {
    const allow = homeEnv.ctx.allow;
    for (const name of ['CLAUDE.md', 'CLAUDE.local.md', '.mcp.json']) {
      expect(() => assertWritable(join(HOME, name), allow)).not.toThrow();
    }
    // The exception is the three exact files, never the surrounding home dir.
    expect(() => assertWritable(join(HOME, 'secret.txt'), allow)).toThrow();
    expect(() => assertWritable(join(HOME, 'package.json'), allow)).toThrow();
  });
});
