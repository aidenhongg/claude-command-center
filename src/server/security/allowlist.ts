/**
 * Realpath-safe path gate (SPEC §11.2). Every read/write target must resolve
 * (symlink-safe) inside an allowlisted root; anything outside is rejected with a
 * 403. For not-yet-existing files we canonicalize the parent directory and
 * re-append the basename. Write targets must additionally not fall inside a
 * read-only subtree (e.g. the plugin cache).
 */
import { realpathSync } from 'node:fs';
import { resolve, dirname, basename, join, sep } from 'node:path';
import type { AllowRoots } from '../../shared/types.js';
import { AppError } from '../../shared/errors.js';

const isWin = process.platform === 'win32';

function norm(p: string): string {
  const r = resolve(p);
  return isWin ? r.toLowerCase() : r;
}

/** True when `child` is `parent` or lives beneath it. */
export function isWithin(parent: string, child: string): boolean {
  const p = norm(parent);
  const c = norm(child);
  if (c === p) return true;
  return c.startsWith(p.endsWith(sep) ? p : p + sep);
}

/**
 * Canonical, symlink-resolved absolute path. Falls back gracefully for paths
 * (or parents) that do not yet exist so new-file writes can be validated — by
 * anchoring to the nearest EXISTING ancestor, realpath-resolved (symlink-safe),
 * then re-appending the missing tail. It never decides membership on an
 * unresolved multi-level path: a not-yet-existing parent later created as a
 * symlink must not be able to escape the allowlist.
 */
export function canonicalize(path: string): string {
  const abs = resolve(path);
  try {
    return realpathSync.native(abs);
  } catch {
    const tail: string[] = [basename(abs)];
    let dir = dirname(abs);
    for (;;) {
      try {
        return join(realpathSync.native(dir), ...tail);
      } catch {
        const parent = dirname(dir);
        if (parent === dir) return abs; // reached the FS root; nothing resolved
        tail.unshift(basename(dir));
        dir = parent;
      }
    }
  }
}

function withinAny(roots: string[], target: string): boolean {
  return roots.some((root) => isWithin(root, target));
}

/** Returns the canonical path if readable; throws AppError(403) otherwise. */
export function assertReadable(path: string, allow: AllowRoots): string {
  const real = canonicalize(path);
  if (withinAny(allow.read, real)) return real;
  throw new AppError('NOT_ALLOWED', 403, 'Path is not within an allowed read location.');
}

/** Returns the canonical path if writable; throws AppError(403) otherwise. */
export function assertWritable(path: string, allow: AllowRoots): string {
  const real = canonicalize(path);
  if (withinAny(allow.readonly, real)) {
    throw new AppError('NOT_ALLOWED', 403, 'This location is read-only.');
  }
  if (withinAny(allow.write, real)) return real;
  throw new AppError('NOT_ALLOWED', 403, 'Path is not within an allowed write location.');
}
