import { describe, it, expect } from 'vitest';
import { parseFrontmatter } from '../../src/server/harness/parsers/frontmatter.js';
import { validateByExtension } from '../../src/server/fileio/validate.js';

// gray-matter's global cache stores the file object BEFORE parsing, so without
// the cache bypass a YAML throw is only observable ONCE per content string —
// every later scan of the same bytes would "parse" clean and the parse-error
// flag would silently vanish (found live: flagged on first scan, gone after the
// next watcher tick).
const BAD = '---\nname: [unclosed\ndescription broken yaml::\n---\nbody\n';

describe('parseFrontmatter', () => {
  it('throws on invalid YAML every time, not just the first (cache bypass)', () => {
    expect(() => parseFrontmatter(BAD)).toThrow();
    expect(() => parseFrontmatter(BAD)).toThrow();
  });

  it('still parses valid frontmatter', () => {
    const { data, body } = parseFrontmatter('---\nname: ok\n---\nhello\n');
    expect(data['name']).toBe('ok');
    expect(body.trim()).toBe('hello');
  });
});

describe('validateByExtension (.md frontmatter)', () => {
  it('keeps warning on repeated validation of the same bad content', () => {
    expect(validateByExtension('a.md', BAD).ok).toBe(false);
    expect(validateByExtension('a.md', BAD).ok).toBe(false);
  });
});
