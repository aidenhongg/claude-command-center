import { describe, it, expect } from 'vitest';
import { fallbackCount, loadTokenizer } from '../../src/server/tokens/estimator.js';

describe('estimator', () => {
  it('fallbackCount is ceil(chars/4) and deterministic', () => {
    expect(fallbackCount('abcd')).toBe(1);
    expect(fallbackCount('abcde')).toBe(2);
    expect(fallbackCount('hello world')).toBe(fallbackCount('hello world'));
  });

  it('loadTokenizer returns a working counter', async () => {
    const { count } = await loadTokenizer();
    expect(count('hello world')).toBeGreaterThan(0);
    expect(count('hello world')).toBe(count('hello world'));
  });
});
