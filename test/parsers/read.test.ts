import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, afterAll } from 'vitest';
import { listChildDirs } from '../../src/server/harness/parsers/read.js';

const tmp = mkdtempSync(join(tmpdir(), 'commandhub-read-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('listChildDirs', () => {
  it('returns [] for a missing directory', async () => {
    expect(await listChildDirs(join(tmp, 'does-not-exist'))).toEqual([]);
  });

  it('returns immediate subdirectories only, never files', async () => {
    mkdirSync(join(tmp, 'a', 'nested'), { recursive: true });
    mkdirSync(join(tmp, 'b'));
    writeFileSync(join(tmp, 'file.md'), 'x', 'utf8');
    expect((await listChildDirs(tmp)).sort()).toEqual([join(tmp, 'a'), join(tmp, 'b')]);
  });
});
