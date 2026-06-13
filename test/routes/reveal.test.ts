/**
 * "Show in file manager" (SPEC §8, decision 31). Two layers:
 *  - revealInFileManager: the platform-correct argv + the spawn/resolve/reject
 *    contract, driven by an injected spawner (no real UI launches).
 *  - POST /api/reveal: read-allowlist 403, missing-file 404, success 200, and a
 *    failed reveal → 500 + a REVEAL_FAILED diagnostic.
 */
import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { dirname, join } from 'node:path';
import { Hono } from 'hono';
import { revealInFileManager, type SpawnFn } from '../../src/server/os/reveal.js';
import { revealRoutes, type RevealFn } from '../../src/server/routes/reveal.js';
import { errorHandler } from '../../src/server/middleware/error.js';
import { makeTestEnv, FIXTURE_HOME } from '../setup.js';

const JSON_HEADERS = { 'content-type': 'application/json' };

/** A spawn that records its argv and emits either 'spawn' (ok) or 'error'. */
function fakeSpawn(emit: 'spawn' | 'error'): {
  spawn: SpawnFn;
  calls: { cmd: string; args: readonly string[]; opts: unknown }[];
} {
  const calls: { cmd: string; args: readonly string[]; opts: unknown }[] = [];
  const spawn = ((cmd: string, args: readonly string[], opts: unknown) => {
    calls.push({ cmd, args, opts });
    const child = new EventEmitter() as EventEmitter & { unref: () => void };
    child.unref = () => undefined;
    queueMicrotask(() => child.emit(emit, emit === 'error' ? new Error('ENOENT') : undefined));
    return child;
  }) as unknown as SpawnFn;
  return { spawn, calls };
}

describe('revealInFileManager — platform argv + spawn contract', () => {
  it('win32 → explorer.exe with /select,<path> as a single argument', async () => {
    const { spawn, calls } = fakeSpawn('spawn');
    await revealInFileManager('C:\\proj\\notes.md', { platform: 'win32', spawn });
    expect(calls[0]).toMatchObject({
      cmd: 'explorer.exe',
      args: ['/select,C:\\proj\\notes.md'],
      opts: { detached: true, stdio: 'ignore' },
    });
  });

  it('darwin → open -R <path>', async () => {
    const { spawn, calls } = fakeSpawn('spawn');
    await revealInFileManager('/Users/a/notes.md', { platform: 'darwin', spawn });
    expect(calls[0]).toMatchObject({ cmd: 'open', args: ['-R', '/Users/a/notes.md'] });
  });

  it('linux → xdg-open <dir> (containing folder, best-effort)', async () => {
    const { spawn, calls } = fakeSpawn('spawn');
    const path = '/home/a/notes.md';
    await revealInFileManager(path, { platform: 'linux', spawn });
    expect(calls[0]).toMatchObject({ cmd: 'xdg-open', args: [dirname(path)] });
  });

  it('rejects when the launcher fails to spawn (only a failed spawn is a failure)', async () => {
    const { spawn } = fakeSpawn('error');
    await expect(revealInFileManager('/x/y.md', { platform: 'linux', spawn })).rejects.toThrow(
      /ENOENT/,
    );
  });
});

describe('POST /api/reveal', () => {
  const env = makeTestEnv();
  const allowed = join(FIXTURE_HOME, '.claude', 'settings.json'); // exists + allowlisted
  const missing = join(FIXTURE_HOME, '.claude', 'does-not-exist-xyz.json'); // allowlisted, absent

  function appWith(reveal: RevealFn): Hono {
    const app = new Hono();
    app.onError(errorHandler(env.ctx));
    app.route('/api', revealRoutes(env.ctx, reveal));
    return app;
  }

  const post = (app: Hono, path: string) =>
    app.request('/api/reveal', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ path }),
    });

  it('rejects a path outside the read allowlist (403), without revealing', async () => {
    let called = false;
    const res = await post(
      appWith(async () => void (called = true)),
      '/etc/passwd',
    );
    expect(res.status).toBe(403);
    expect(called).toBe(false);
  });

  it('returns 404 for an allowlisted-but-missing file', async () => {
    const res = await post(
      appWith(async () => undefined),
      missing,
    );
    expect(res.status).toBe(404);
  });

  it('reveals an existing allowlisted file (200), calling the impl with the realpath', async () => {
    const seen: string[] = [];
    const res = await post(
      appWith(async (p) => void seen.push(p)),
      allowed,
    );
    expect(res.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.endsWith('settings.json')).toBe(true);
  });

  it('maps a reveal failure to 500 + a REVEAL_FAILED diagnostic', async () => {
    const res = await post(
      appWith(() => Promise.reject(new Error('spawn ENOENT'))),
      allowed,
    );
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('REVEAL_FAILED');
    expect(env.logger.recent().some((d) => d.code === 'REVEAL_FAILED')).toBe(true);
  });
});
