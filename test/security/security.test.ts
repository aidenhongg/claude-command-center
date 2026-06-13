import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, symlinkSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertReadable, assertWritable, isWithin } from '../../src/server/security/allowlist.js';
import { tokensMatch, generateToken } from '../../src/server/security/token.js';
import { maskSecrets, isSecretValue } from '../../src/server/security/mask.js';
import { SECRET_MASK } from '../../src/shared/constants.js';
import { AppError } from '../../src/shared/errors.js';
import type { AllowRoots } from '../../src/shared/types.js';
import { FIXTURE_HOME } from '../setup.js';

const allow: AllowRoots = {
  read: [FIXTURE_HOME],
  write: [FIXTURE_HOME],
  readonly: [join(FIXTURE_HOME, '.claude', 'plugins')],
};

describe('allowlist', () => {
  it('accepts in-root paths', () => {
    expect(() =>
      assertReadable(join(FIXTURE_HOME, '.claude', 'settings.json'), allow),
    ).not.toThrow();
  });

  it('rejects traversal outside the root', () => {
    expect(() => assertReadable(join(FIXTURE_HOME, '..', '..', 'etc', 'passwd'), allow)).toThrow(
      AppError,
    );
  });

  it('blocks writes to read-only subtrees (plugin cache)', () => {
    const pluginFile = join(FIXTURE_HOME, '.claude', 'plugins', 'cache', 'x', 'plugin.json');
    expect(() => assertWritable(pluginFile, allow)).toThrow(AppError);
  });

  it('isWithin handles separators and is not fooled by prefixes', () => {
    expect(isWithin(FIXTURE_HOME, join(FIXTURE_HOME, 'a', 'b'))).toBe(true);
    expect(isWithin(join(FIXTURE_HOME, 'a'), FIXTURE_HOME)).toBe(false);
    expect(isWithin(FIXTURE_HOME, FIXTURE_HOME + '-sibling')).toBe(false);
  });

  it('resolves a not-yet-existing target through the nearest existing ancestor (symlink-safe)', () => {
    // <base>/in is allowed; <base>/out is NOT. A deep not-yet-existing path is
    // fine under the real root, but one whose missing parent sits under an
    // in-root symlink to OUT must resolve out and be rejected — the
    // multi-level-missing fallback must never decide on the unresolved string.
    const base = mkdtempSync(join(tmpdir(), 'commandhub-allow-'));
    try {
      mkdirSync(join(base, 'in'));
      mkdirSync(join(base, 'out'));
      const root = realpathSync.native(join(base, 'in')); // realpath both sides so
      const out = realpathSync.native(join(base, 'out')); // the compare is consistent
      const localAllow: AllowRoots = { read: [root], write: [root], readonly: [] };

      // new nested file/dir creation under the real root still works
      expect(() => assertWritable(join(root, 'a', 'b', 'new.md'), localAllow)).not.toThrow();

      // …but a deep target under an in-root symlink to OUT escapes → rejected
      symlinkSync(out, join(root, 'link'), 'junction');
      expect(() => assertWritable(join(root, 'link', 'newdir', 'evil.md'), localAllow)).toThrow(
        AppError,
      );
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

describe('token', () => {
  it('matches identical tokens and rejects different ones', () => {
    const t = generateToken();
    expect(tokensMatch(t, t)).toBe(true);
    expect(tokensMatch(t, t + 'x')).toBe(false);
    expect(tokensMatch('a', 'bb')).toBe(false);
  });
});

describe('mask', () => {
  it('masks secret keys/values but preserves structure', () => {
    const masked = maskSecrets({
      env: { API_KEY: 'sk-ant-abc1234567890', SAFE: 'plain' },
      url: 'http://localhost',
    }) as { env: { API_KEY: string; SAFE: string }; url: string };
    expect(masked.env.API_KEY).toBe(SECRET_MASK);
    expect(masked.env.SAFE).toBe('plain');
    expect(masked.url).toBe('http://localhost');
  });

  it('detects secret value shapes', () => {
    expect(isSecretValue('sk-ant-abcdefghijkl')).toBe(true);
    expect(isSecretValue('hello')).toBe(false);
  });

  it('masks a distinctive token EMBEDDED in a larger string (not only as a whole value)', () => {
    // Regression: SECRET_VALUE_PATTERNS were once `^`-anchored, so a secret
    // inside a hook/MCP command, header, or URL slipped through (SPEC §11.4).
    expect(isSecretValue('curl -H "Authorization: Bearer sk-ant-abc1234567890" https://x')).toBe(
      true,
    );
    expect(isSecretValue('https://host/cb?token=ghp_ABCDEFGHIJKLMNOPQRST12345')).toBe(true);
    const masked = maskSecrets({
      command: 'curl -H "x-api-key: sk-ant-abc1234567890" https://api',
    }) as { command: string };
    expect(masked.command).toBe(SECRET_MASK);
    // …but the broad hex/base64 catch-alls stay whole-value anchored, so ordinary
    // prose containing a short hex-ish word is NOT over-masked.
    expect(isSecretValue('the commit abc123 fixed it')).toBe(false);
    // …and the `\b` boundary keeps a token-shaped substring buried mid-word from
    // false-positive masking an ordinary value.
    expect(isSecretValue('npx ask-the-user-something-or-other')).toBe(false);
  });
});
