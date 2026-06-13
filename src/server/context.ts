/**
 * ServerContext — the single dependency-injection seam (IMPLEMENT §7.1). Tests
 * construct one pointing at fixtures; nothing else touches a real home dir or
 * globals. Token counting is cached by (path, mtime). The context is immutable
 * except for `refreshRoots()`, which re-runs the injected resolver (the watcher
 * calls it when ~/.claude.json changes) and rebuilds the allowlist.
 */
import type { AllowRoots, CountText, Roots } from '../shared/types.js';
import type { Logger } from './diagnostics/logger.js';
import type { CountFn } from './tokens/estimator.js';
import { buildAllowRoots } from './harness/paths.js';
import { makeAppDir, type AppDir } from './appdir.js';

export interface ServerContext {
  roots: Roots;
  allow: AllowRoots;
  token: string;
  logger: Logger;
  appDir: AppDir;
  countTokens: CountText;
  devMode: boolean;
  /** Re-resolve roots (watcher-driven on ~/.claude.json changes). */
  refreshRoots(): void;
}

export interface MakeContextOptions {
  roots: Roots;
  token: string;
  logger: Logger;
  count: CountFn;
  devMode?: boolean;
  /** Re-resolver for refreshRoots(); when absent, refreshRoots is a no-op. */
  resolveRoots?: () => Roots;
}

function makeCachedCounter(base: CountFn): CountText {
  const cache = new Map<string, number>();
  return (text, key) => {
    if (!key) return base(text);
    const cacheKey = `${key.path} ${key.mtime}`;
    const hit = cache.get(cacheKey);
    if (hit !== undefined) return hit;
    const n = base(text);
    cache.set(cacheKey, n);
    return n;
  };
}

export function makeContext(opts: MakeContextOptions): ServerContext {
  let roots = opts.roots;
  let allow = buildAllowRoots(roots);
  return {
    token: opts.token,
    logger: opts.logger,
    appDir: makeAppDir(opts.roots.appHome),
    countTokens: makeCachedCounter(opts.count),
    devMode: opts.devMode ?? false,
    get roots() {
      return roots;
    },
    get allow() {
      return allow;
    },
    refreshRoots() {
      if (!opts.resolveRoots) return;
      roots = opts.resolveRoots();
      allow = buildAllowRoots(roots);
    },
  };
}
