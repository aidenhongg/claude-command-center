import { describe, it, expect, afterAll, beforeEach, afterEach } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  statSync,
  rmSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../../src/server/index.js';
import { makeContext } from '../../src/server/context.js';
import { makeBus } from '../../src/server/watch.js';
import { makeLogger } from '../../src/server/diagnostics/logger.js';
import { fallbackCount } from '../../src/server/tokens/estimator.js';
import type { Roots } from '../../src/shared/types.js';
import { makeTestEnv, FIXTURE_HOME } from '../setup.js';

const LOOPBACK = { host: '127.0.0.1' };
const TOKEN = { 'x-commandhub-token': 'test-token' };
const JSON_HEADERS = { ...LOOPBACK, ...TOKEN, 'content-type': 'application/json' };

describe('auth + read routes (fixture-backed)', () => {
  const env = makeTestEnv();
  const app = createServer(env.ctx);
  afterAll(() => env.cleanup());

  it('rejects requests without a token (403)', async () => {
    const res = await app.request('/api/harness', { headers: { ...LOOPBACK } });
    expect(res.status).toBe(403);
  });

  it('serves an UNauthenticated /api/health probe for single-instance reuse (D3)', async () => {
    const res = await app.request('/api/health', { headers: { ...LOOPBACK } }); // no token
    expect(res.status).toBe(200);
    const body = (await res.json()) as { app: string; version: string };
    expect(body.app).toBe('commandhub');
    expect(typeof body.version).toBe('string');
  });

  it('serves the SPA with Referrer-Policy: no-referrer (the URL token must not leak, §11.3)', async () => {
    const res = await app.request('/', { headers: { ...LOOPBACK } }); // ungated static
    expect(res.status).toBe(200);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('rejects a non-loopback origin (403)', async () => {
    const res = await app.request('/api/harness', {
      headers: { ...LOOPBACK, ...TOKEN, origin: 'http://evil.example.com' },
    });
    expect(res.status).toBe(403);
  });

  it('rejects an over-cap request body (413) — ingress mirror of the fetch cap', async () => {
    const body = JSON.stringify({ text: 'a'.repeat(10_000_001) }); // > MAX_REQUEST_BYTES
    const res = await app.request('/api/tokens', { method: 'POST', headers: JSON_HEADERS, body });
    expect(res.status).toBe(413);
  });

  it('serves the multi-project harness scan (no budget, projects array)', async () => {
    const res = await app.request('/api/harness', { headers: { ...LOOPBACK, ...TOKEN } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: { module: string }[];
      projects: { path: string; isCurrent: boolean }[];
      generatedAt: string;
      budget?: unknown;
    };
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBeGreaterThan(0);
    expect(body.projects.length).toBe(2);
    expect(body.budget).toBeUndefined();
    expect(typeof body.generatedAt).toBe('string');
  });

  it('reads an allowed file', async () => {
    const path = join(FIXTURE_HOME, '.claude', 'settings.json');
    const res = await app.request(`/api/file?path=${encodeURIComponent(path)}`, {
      headers: { ...LOOPBACK, ...TOKEN },
    });
    expect(res.status).toBe(200);
    const dto = (await res.json()) as { content: string; editable: boolean };
    expect(dto.content).toContain('"model"');
    expect(dto.editable).toBe(true);
  });

  it('rejects reading a path outside the allowlist (403)', async () => {
    const res = await app.request(`/api/file?path=${encodeURIComponent('/etc/passwd')}`, {
      headers: { ...LOOPBACK, ...TOKEN },
    });
    expect(res.status).toBe(403);
  });

  it('serves an ancestor CLAUDE.md as an editable exact-file allowlist entry (ERRORS B2)', async () => {
    const path = join(FIXTURE_HOME, '..', 'CLAUDE.md');
    const res = await app.request(`/api/file?path=${encodeURIComponent(path)}`, {
      headers: { ...LOOPBACK, ...TOKEN },
    });
    expect(res.status).toBe(200);
    const dto = (await res.json()) as { content: string; editable: boolean };
    expect(dto.content).toContain('Ancestor instructions');
    expect(dto.editable).toBe(true);
    // the allow entry is the exact file — its siblings stay outside the allowlist
    const sibling = join(FIXTURE_HOME, '..', 'not-allowed.md');
    const blocked = await app.request(`/api/file?path=${encodeURIComponent(sibling)}`, {
      headers: { ...LOOPBACK, ...TOKEN },
    });
    expect(blocked.status).toBe(403);
  });
});

describe('write/create/delete/toggle routes (temp-backed)', () => {
  let tmp: string;
  let personal: string;
  let project: string;
  let app: ReturnType<typeof createServer>;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'commandhub-routes-'));
    personal = join(tmp, '.claude');
    project = join(tmp, 'proj');
    mkdirSync(personal, { recursive: true });
    mkdirSync(join(project, '.claude'), { recursive: true });
    writeFileSync(join(personal, 'settings.json'), '{\n  "a": 1\n}\n', 'utf8');
    const roots: Roots = {
      personal,
      claudeJson: join(tmp, '.claude.json'),
      appHome: join(tmp, 'apphome'),
      projects: [project],
      homeProject: tmp, // this env's "home dir" is itself a known project (B7)
      currentProject: project,
      managed: null,
    };
    const ctx = makeContext({
      roots,
      token: 'test-token',
      logger: makeLogger({ clock: () => '2026-01-01T00:00:00.000Z' }),
      count: fallbackCount,
    });
    app = createServer(ctx);
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it('PUT writes a file and returns mtime + tokens', async () => {
    const target = join(personal, 'settings.json');
    const mtime = statSync(target).mtimeMs;
    const res = await app.request('/api/file', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ path: target, content: '{\n  "a": 2\n}\n', expectedMtime: mtime }),
    });
    expect(res.status).toBe(200);
  });

  it('GET on a missing allowlisted file returns missing:true; PUT then creates it (D9)', async () => {
    rmSync(join(project, '.claude'), { recursive: true, force: true });
    const target = join(project, '.claude', 'settings.local.json');
    const res = await app.request(`/api/file?path=${encodeURIComponent(target)}`, {
      headers: { ...LOOPBACK, ...TOKEN },
    });
    expect(res.status).toBe(200);
    const dto = (await res.json()) as { content: string; mtime: number; missing?: boolean };
    expect(dto).toMatchObject({ content: '', mtime: 0, missing: true });

    const put = await app.request('/api/file', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ path: target, content: '{}\n', expectedMtime: 0 }),
    });
    expect(put.status).toBe(200); // parent .claude/ dir created on the way
    expect(readFileSync(target, 'utf8')).toBe('{}\n');
  });

  it('GET on a directory stays 404 (missing-file semantics are for files only)', async () => {
    const res = await app.request(`/api/file?path=${encodeURIComponent(personal)}`, {
      headers: { ...LOOPBACK, ...TOKEN },
    });
    expect(res.status).toBe(404);
  });

  it('PUT with a stale mtime returns 409; invalid JSON returns 422', async () => {
    const target = join(personal, 'settings.json');
    const stale = await app.request('/api/file', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ path: target, content: '{}', expectedMtime: 1 }),
    });
    expect(stale.status).toBe(409);
    const mtime = statSync(target).mtimeMs;
    const invalid = await app.request('/api/file', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ path: target, content: 'nope', expectedMtime: mtime }),
    });
    expect(invalid.status).toBe(422);
  });

  it('POST /api/items creates a skill from the template (201), then 409 on conflict', async () => {
    const body = JSON.stringify({
      module: 'skill',
      target: { scope: 'project', projectPath: project },
      name: 'my-skill',
    });
    const res = await app.request('/api/items', { method: 'POST', headers: JSON_HEADERS, body });
    expect(res.status).toBe(201);
    const { path } = (await res.json()) as { path: string };
    expect(path.endsWith('SKILL.md')).toBe(true);
    expect(readFileSync(path, 'utf8')).toContain('name: my-skill');

    const again = await app.request('/api/items', { method: 'POST', headers: JSON_HEADERS, body });
    expect(again.status).toBe(409);
  });

  it('POST /api/items → 422 NO_CREATE for tools, 422 for bad names', async () => {
    const tool = await app.request('/api/items', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ module: 'tool', target: { scope: 'personal' }, name: 'x' }),
    });
    expect(tool.status).toBe(422);
    const bad = await app.request('/api/items', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ module: 'skill', target: { scope: 'personal' }, name: '../evil' }),
    });
    expect(bad.status).toBe(422);
  });

  it('home project: memory creates into its state dir; component creates are refused (B7)', async () => {
    const mem = await app.request('/api/items', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        module: 'memory',
        target: { scope: 'project', projectPath: tmp },
        name: 'note',
      }),
    });
    expect(mem.status).toBe(201);
    const { path } = (await mem.json()) as { path: string };
    expect(path).toContain(join(personal, 'projects'));
    expect(readFileSync(path, 'utf8')).toContain('name: note');

    // A component create would land in <home>/.claude — the personal scope.
    const skill = await app.request('/api/items', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        module: 'skill',
        target: { scope: 'project', projectPath: tmp },
        name: 'nope',
      }),
    });
    expect(skill.status).toBe(422);
    const envelope = (await skill.json()) as { error: { message: string } };
    expect(envelope.error.message).toContain('personal');
  });

  it('toggle → 422 for the home project (no honest per-project mechanism; B7)', async () => {
    const res = await app.request('/api/toggle', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ module: 'skill', name: 'review', projectPath: tmp, disabled: true }),
    });
    expect(res.status).toBe(422);
  });

  it('DELETE removes a whole skill dir with a backup; revert restores it', async () => {
    const create = await app.request('/api/items', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ module: 'skill', target: { scope: 'personal' }, name: 'doomed' }),
    });
    const { path } = (await create.json()) as { path: string };
    const skillDir = join(personal, 'skills', 'doomed');
    expect(existsSync(skillDir)).toBe(true);

    // Edit the SKILL.md (leaves a FILE backup of the template) and add an
    // asset, so revert must prefer the newer DIRECTORY backup from the delete.
    const opened = await app.request(`/api/file?path=${encodeURIComponent(path)}`, {
      headers: { ...LOOPBACK, ...TOKEN },
    });
    const { mtime } = (await opened.json()) as { mtime: number };
    const edited = '---\nname: doomed\ndescription: edited\n---\n\nEdited body.\n';
    const put = await app.request('/api/file', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ path, content: edited, expectedMtime: mtime }),
    });
    expect(put.status).toBe(200);
    writeFileSync(join(skillDir, 'asset.txt'), 'asset\n');

    const del = await app.request(`/api/file?path=${encodeURIComponent(path)}`, {
      method: 'DELETE',
      headers: { ...LOOPBACK, ...TOKEN },
    });
    expect(del.status).toBe(200);
    expect(existsSync(skillDir)).toBe(false);

    // The UI reverts by the item's filePath — the SKILL.md, not the directory.
    const revert = await app.request('/api/revert', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ path }),
    });
    expect(revert.status).toBe(200);
    expect(readFileSync(join(skillDir, 'SKILL.md'), 'utf8')).toBe(edited);
    expect(readFileSync(join(skillDir, 'asset.txt'), 'utf8')).toBe('asset\n');
  });

  it('DELETE rejects paths outside the allowlist (403)', async () => {
    const res = await app.request(`/api/file?path=${encodeURIComponent('/etc/passwd')}`, {
      method: 'DELETE',
      headers: { ...LOOPBACK, ...TOKEN },
    });
    expect(res.status).toBe(403);
  });

  it('toggle disables via skillOverrides in the project settings.local.json, enable removes it', async () => {
    const body = (disabled: boolean): string =>
      JSON.stringify({ module: 'skill', name: 'review', projectPath: project, disabled });
    const localFile = join(project, '.claude', 'settings.local.json');

    const off = await app.request('/api/toggle', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: body(true),
    });
    expect(off.status).toBe(200);
    expect(JSON.parse(readFileSync(localFile, 'utf8'))).toEqual({
      skillOverrides: { review: 'off' },
    });

    const on = await app.request('/api/toggle', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: body(false),
    });
    expect(on.status).toBe(200);
    expect(JSON.parse(readFileSync(localFile, 'utf8'))).toEqual({});
  });

  it('toggle writes Agent()/tool deny rules and only ever touches settings.local.json', async () => {
    await app.request('/api/toggle', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        module: 'subagent',
        name: 'helper',
        projectPath: project,
        disabled: true,
      }),
    });
    await app.request('/api/toggle', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        module: 'tool',
        name: 'WebFetch',
        projectPath: project,
        disabled: true,
      }),
    });
    const local = JSON.parse(
      readFileSync(join(project, '.claude', 'settings.local.json'), 'utf8'),
    ) as {
      permissions: { deny: string[] };
    };
    expect(local.permissions.deny).toEqual(['Agent(helper)', 'WebFetch']);
    // personal settings untouched
    expect(readFileSync(join(personal, 'settings.json'), 'utf8')).toContain('"a": 1');
  });

  it('toggle → 409 LOCKED when the disable comes from another file, 422 when no mechanism', async () => {
    writeFileSync(
      join(personal, 'settings.json'),
      '{ "skillOverrides": { "review": "off" } }',
      'utf8',
    );
    const locked = await app.request('/api/toggle', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        module: 'skill',
        name: 'review',
        projectPath: project,
        disabled: false,
      }),
    });
    expect(locked.status).toBe(409);
    const env = (await locked.json()) as { error: { message: string } };
    expect(env.error.message).toContain('settings.json');

    const none = await app.request('/api/toggle', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ module: 'context', name: 'x', projectPath: project, disabled: true }),
    });
    expect(none.status).toBe(422);
  });

  it('toggle refuses to modify a malformed settings.local.json (422)', async () => {
    writeFileSync(join(project, '.claude', 'settings.local.json'), '{ not json', 'utf8');
    const res = await app.request('/api/toggle', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        module: 'skill',
        name: 'review',
        projectPath: project,
        disabled: true,
      }),
    });
    expect(res.status).toBe(422);
  });
});

describe('DELETE /api/projects (forget from ~/.claude.json)', () => {
  let tmp: string;
  let personal: string;
  let projA: string;
  let projB: string;
  let claudeJson: string;
  let backups: string;
  let app: ReturnType<typeof createServer>;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'commandhub-projects-'));
    personal = join(tmp, '.claude');
    projA = join(tmp, 'projA');
    projB = join(tmp, 'projB');
    mkdirSync(personal, { recursive: true });
    mkdirSync(join(projA, '.claude'), { recursive: true });
    mkdirSync(join(projB, '.claude'), { recursive: true });
    claudeJson = join(tmp, '.claude.json');
    writeFileSync(
      claudeJson,
      JSON.stringify(
        {
          oauthAccount: { accessToken: 'keep-me' },
          mcpServers: { fetch: { command: 'npx' } },
          // tmp doubles as this env's home dir, listed as a project (B7).
          projects: { [projA]: { history: [1, 2] }, [projB]: {}, [tmp]: {} },
        },
        null,
        2,
      ),
      'utf8',
    );
    // Injected re-resolver so refreshRoots() is observable through /api/harness.
    // Routes the home key to homeProject like the real resolver (B7).
    const resolveRoots = (): Roots => {
      let keys: string[] = [];
      try {
        const json = JSON.parse(readFileSync(claudeJson, 'utf8')) as {
          projects?: Record<string, unknown>;
        };
        keys = Object.keys(json.projects ?? {});
      } catch {
        /* malformed → no projects */
      }
      return {
        personal,
        claudeJson,
        appHome: join(tmp, 'apphome'),
        projects: keys.filter((k) => k !== tmp),
        homeProject: keys.includes(tmp) ? tmp : null,
        currentProject: null,
        managed: null,
      };
    };
    const ctx = makeContext({
      roots: resolveRoots(),
      token: 'test-token',
      logger: makeLogger({ clock: () => '2026-01-01T00:00:00.000Z' }),
      count: fallbackCount,
      resolveRoots,
    });
    backups = ctx.appDir.backups;
    app = createServer(ctx);
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it('removes exactly the matching keys, keeps every other top-level key, backs up', async () => {
    const res = await app.request('/api/projects', {
      method: 'DELETE',
      headers: JSON_HEADERS,
      body: JSON.stringify({ paths: [projA] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, removed: [projA] });

    const after = JSON.parse(readFileSync(claudeJson, 'utf8')) as Record<string, unknown>;
    expect(after['projects']).toEqual({ [projB]: {}, [tmp]: {} });
    expect(after['oauthAccount']).toEqual({ accessToken: 'keep-me' });
    expect(after['mcpServers']).toEqual({ fetch: { command: 'npx' } });
    expect(readdirSync(backups)).toHaveLength(1); // a ~/.claude.json backup group

    // refreshRoots() ran: the next scan no longer lists the project.
    const harness = await app.request('/api/harness', { headers: { ...LOOPBACK, ...TOKEN } });
    const scan = (await harness.json()) as { projects: { path: string }[] };
    expect(scan.projects.map((p) => p.path).sort()).toEqual([projB, tmp].sort());
  });

  it('forgets the home-as-project key like any other project (B7)', async () => {
    const res = await app.request('/api/projects', {
      method: 'DELETE',
      headers: JSON_HEADERS,
      body: JSON.stringify({ paths: [tmp] }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, removed: [tmp] });
    const after = JSON.parse(readFileSync(claudeJson, 'utf8')) as Record<string, unknown>;
    expect(after['projects']).toEqual({ [projA]: { history: [1, 2] }, [projB]: {} });
    // refreshRoots() ran: the home tab is gone from the next scan.
    const harness = await app.request('/api/harness', { headers: { ...LOOPBACK, ...TOKEN } });
    const scan = (await harness.json()) as { projects: { path: string }[] };
    expect(scan.projects.map((p) => p.path).sort()).toEqual([projA, projB].sort());
  });

  it('422 on an unknown project — nothing written (all-or-nothing)', async () => {
    const before = readFileSync(claudeJson, 'utf8');
    const res = await app.request('/api/projects', {
      method: 'DELETE',
      headers: JSON_HEADERS,
      body: JSON.stringify({ paths: [projA, join(tmp, 'nope')] }),
    });
    expect(res.status).toBe(422);
    expect(readFileSync(claudeJson, 'utf8')).toBe(before);
  });

  it('422 on malformed ~/.claude.json — the file is never modified', async () => {
    writeFileSync(claudeJson, '{ not json', 'utf8');
    const res = await app.request('/api/projects', {
      method: 'DELETE',
      headers: JSON_HEADERS,
      body: JSON.stringify({ paths: [projA] }),
    });
    expect(res.status).toBe(422);
    expect(readFileSync(claudeJson, 'utf8')).toBe('{ not json');
  });
});

describe('events route (SSE smoke)', () => {
  it('emits hello on connect and scan-changed on a bus tick', async () => {
    const env = makeTestEnv();
    const bus = makeBus();
    bus.available = true;
    const app = createServer(env.ctx, bus);
    try {
      const res = await app.request('/api/events?t=test-token', { headers: { ...LOOPBACK } });
      expect(res.status).toBe(200);
      const reader = (res.body as ReadableStream<Uint8Array>).getReader();
      const decoder = new TextDecoder();

      const first = await reader.read();
      expect(decoder.decode(first.value)).toContain('event: hello');

      bus.publish();
      const second = await reader.read();
      expect(decoder.decode(second.value)).toContain('event: scan-changed');
      await reader.cancel();
    } finally {
      env.cleanup();
    }
  });
});
