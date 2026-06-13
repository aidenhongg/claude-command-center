/**
 * Single-instance record (D3). The reuse decision (probeHealthyInstance) is
 * exercised against a definitely-closed port so it stays hermetic: an
 * unreachable record is treated as stale and removed.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readInstance,
  writeInstance,
  removeInstance,
  dashboardUrl,
  probeHealthyInstance,
  type InstanceRecord,
} from '../../src/server/instance.js';

let tmp = '';
afterEach(() => tmp && rmSync(tmp, { recursive: true, force: true }));
function dir(): string {
  tmp = mkdtempSync(join(tmpdir(), 'commandhub-instance-'));
  return tmp;
}

const rec: InstanceRecord = {
  port: 7878,
  token: 'tok',
  pid: 1234,
  startedAt: '2026-06-12T00:00:00Z',
};

describe('instance record I/O', () => {
  it('round-trips a record and builds the tokened URL', () => {
    const path = join(dir(), 'instance.json');
    writeInstance(path, rec);
    expect(readInstance(path)).toEqual(rec);
    expect(dashboardUrl(rec.port, rec.token)).toBe('http://127.0.0.1:7878/?t=tok');
  });

  it('returns null for an absent, malformed, or schema-mismatched record', () => {
    const d = dir();
    expect(readInstance(join(d, 'missing.json'))).toBeNull();
    const bad = join(d, 'bad.json');
    writeFileSync(bad, '{ not json');
    expect(readInstance(bad)).toBeNull();
    const wrong = join(d, 'wrong.json');
    writeFileSync(wrong, JSON.stringify({ port: 'nope' }));
    expect(readInstance(wrong)).toBeNull();
  });

  it('removeInstance deletes the file and is a no-op when absent', () => {
    const path = join(dir(), 'instance.json');
    writeInstance(path, rec);
    expect(existsSync(path)).toBe(true);
    removeInstance(path);
    expect(existsSync(path)).toBe(false);
    expect(() => removeInstance(path)).not.toThrow();
  });
});

describe('probeHealthyInstance', () => {
  it('treats an unreachable recorded instance as stale and removes it', async () => {
    const path = join(dir(), 'instance.json');
    // Port 1 is privileged and never serves our health endpoint → ECONNREFUSED.
    writeInstance(path, { ...rec, port: 1 });
    expect(await probeHealthyInstance(path)).toBeNull();
    expect(existsSync(path)).toBe(false); // stale record cleaned up
  });

  it('returns null when there is no record', async () => {
    expect(await probeHealthyInstance(join(dir(), 'none.json'))).toBeNull();
  });
});
