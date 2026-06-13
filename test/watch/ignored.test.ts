/**
 * The watcher ignore predicate (ERRORS B4): live Claude sessions constantly
 * rewrite ~/.claude/{todos,file-history,session-env,shell-snapshots,paste-cache}
 * + history.jsonl and the per-project transcript files; none is config we scan,
 * so the watcher must stay off them or it loops a debounced rescan for nothing.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { ignoredPaths } from '../../src/server/watch.js';
import { STATE } from '../../src/shared/paths-spec.js';

const personal = join('/home', 'u', '.claude');
const stateRoot = join(personal, STATE.projects);
const ignored = ignoredPaths(personal, stateRoot);
const enc = 'C--Users-u-proj';

describe('watcher ignore predicate (ERRORS B4)', () => {
  it('ignores the non-config session-churn subtrees + history.jsonl', () => {
    for (const seg of ['todos', 'file-history', 'session-env', 'shell-snapshots', 'paste-cache']) {
      expect(ignored(join(personal, seg))).toBe(true);
      expect(ignored(join(personal, seg, 'anything.json'))).toBe(true);
    }
    expect(ignored(join(personal, 'history.jsonl'))).toBe(true);
  });

  it('ignores transcript churn under projects/<enc> but keeps memory + workflows', () => {
    expect(ignored(join(stateRoot, enc, 'transcript.jsonl'))).toBe(true);
    expect(ignored(join(stateRoot, enc, 'session-env.json'))).toBe(true);
    expect(ignored(join(stateRoot, enc, STATE.memory, 'MEMORY.md'))).toBe(false);
    expect(ignored(join(stateRoot, enc, STATE.workflows, 'run.mjs'))).toBe(false);
  });

  it('does not ignore real config files, the personal root, or projects/<enc>', () => {
    expect(ignored(personal)).toBe(false);
    expect(ignored(join(personal, 'skills', 'review', 'SKILL.md'))).toBe(false);
    expect(ignored(join(personal, 'commands', 'deploy.md'))).toBe(false);
    expect(ignored(join(personal, 'settings.json'))).toBe(false);
    expect(ignored(stateRoot)).toBe(false);
    expect(ignored(join(stateRoot, enc))).toBe(false); // projects/<enc> itself
  });
});
