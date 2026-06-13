/**
 * Token estimator (SPEC §7). Uses gpt-tokenizer's o200k_base encoding as a
 * *labeled approximation* (`≈`); if it cannot be loaded we fall back to
 * `ceil(chars / 4)`. The encoder is loaded once at startup (`loadTokenizer`) so
 * the per-call `count` function stays synchronous; per-(path,mtime) caching is
 * layered on in `server/context.ts`.
 *
 * Depends on nothing but the runtime — the caller logs the fallback diagnostic,
 * keeping this module a pure leaf (§15).
 */
export type CountFn = (text: string) => number;

export function fallbackCount(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface LoadedTokenizer {
  count: CountFn;
  usedFallback: boolean;
}

export async function loadTokenizer(): Promise<LoadedTokenizer> {
  try {
    const mod = await import('gpt-tokenizer/encoding/o200k_base');
    const encode = mod.encode;
    const count: CountFn = (text) => encode(text).length;
    // Sanity-check the import actually works before committing to it.
    count('warmup');
    return { count, usedFallback: false };
  } catch {
    return { count: fallbackCount, usedFallback: true };
  }
}
