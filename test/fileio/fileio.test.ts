import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFile, revertFile, type WriteDeps } from '../../src/server/fileio/write.js';
import { safeRead } from '../../src/server/fileio/read.js';
import { makeLogger } from '../../src/server/diagnostics/logger.js';
import { fallbackCount } from '../../src/server/tokens/estimator.js';
import type { Roots } from '../../src/shared/types.js';

let tmp: string;
let target: string;
let deps: WriteDeps;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'commandhub-fileio-'));
  target = join(tmp, 'settings.json');
  writeFileSync(target, '{\n  "a": 1\n}\n', 'utf8');
  const roots: Roots = {
    personal: tmp,
    claudeJson: join(tmp, '.claude.json'),
    appHome: join(tmp, 'apphome'),
    projects: [],
    homeProject: null,
    currentProject: null,
    managed: null,
  };
  deps = {
    allow: { read: [tmp], write: [tmp], readonly: [] },
    roots,
    countTokens: fallbackCount,
    backupsDir: join(tmp, 'backups'),
    logger: makeLogger({ clock: () => '2026-01-01T00:00:00.000Z' }),
  };
});

afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('writeFile', () => {
  it('rejects a stale mtime (409 semantics)', async () => {
    const res = await writeFile(target, '{"a":2}', 0, false, deps);
    expect(res).toMatchObject({ ok: false, reason: 'stale' });
  });

  it('writes atomically and creates a backup', async () => {
    const mtime = statSync(target).mtimeMs;
    const res = await writeFile(target, '{\n  "a": 2\n}\n', mtime, false, deps);
    expect(res.ok).toBe(true);
    expect(readFileSync(target, 'utf8')).toContain('"a": 2');
    // a backup of the prior content now exists
    const after = await revertFile(target, deps);
    expect(after.content).toContain('"a": 1');
  });

  it('blocks invalid JSON unless overridden', async () => {
    const mtime = statSync(target).mtimeMs;
    const blocked = await writeFile(target, 'not json', mtime, false, deps);
    expect(blocked).toMatchObject({ ok: false, reason: 'invalid' });

    const mtime2 = statSync(target).mtimeMs;
    const forced = await writeFile(target, 'not json', mtime2, true, deps);
    expect(forced.ok).toBe(true);
    expect(readFileSync(target, 'utf8')).toBe('not json');
  });

  it('rejects writes outside the allowlist (not-allowed)', async () => {
    const outside = join(tmpdir(), 'commandhub-outside.json');
    const res = await writeFile(outside, '{}', 0, false, deps);
    expect(res).toMatchObject({ ok: false, reason: 'not-allowed' });
  });

  it('creates a new file, parent directories included (D9)', async () => {
    const fresh = join(tmp, 'no-dir-yet', 'settings.local.json');
    const res = await writeFile(fresh, '{}\n', 0, false, deps);
    expect(res.ok).toBe(true);
    expect(readFileSync(fresh, 'utf8')).toBe('{}\n');
  });
});

describe('safeRead', () => {
  it('returns content + editable + tokens for an allowed file', async () => {
    const dto = await safeRead(target, deps);
    expect(dto.content).toContain('"a": 1');
    expect(dto.editable).toBe(true);
    expect(dto.tokens).toBeGreaterThan(0);
  });

  it('returns a blank missing DTO for an allowlisted path that does not exist (D9)', async () => {
    const dto = await safeRead(join(tmp, 'not-here.json'), deps);
    expect(dto).toMatchObject({ content: '', mtime: 0, tokens: 0, missing: true, editable: true });
  });
});
