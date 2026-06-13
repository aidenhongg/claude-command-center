/**
 * The ACTIVE built-in catalog. Seeded from the committed generated module
 * (`parsers/generated/builtins.ts`), and possibly newer from the
 * `~/.commandhub/builtins.json` cache the startup refresh writes
 * (builtins/refresh.ts, SPEC §11.1 / D1). Parsers read {@link getCatalog} rather
 * than importing the generated module directly — so an at-most-daily docs
 * refresh swaps the data in place and the next scan reflects it (SSE tick → the
 * GUI shows fresh catalog DATA, not a notification).
 *
 * GUI-quiet on any cache problem: a corrupt/invalid cache is logged to the
 * console/log and ignored — the baked module wins (D1, the user-decided
 * exception to the loud-GUI norm).
 */
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { writeAtomic } from '../../fileio/atomic.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import type { Logger } from '../../diagnostics/logger.js';
import {
  BUILTIN_TOOLS,
  BUILTIN_SKILLS,
  BUILTIN_SUBAGENTS,
  BUILTINS_SOURCE,
} from '../parsers/generated/builtins.js';
import { validateCatalog, CATALOG_FLOORS, type Catalog } from './docs-catalog.js';

const entrySchema = z.object({ name: z.string(), description: z.string() });
const subagentSchema = entrySchema.extend({ model: z.string() });

/**
 * The on-disk cache shape (`~/.commandhub/builtins.json`). `fetchedAt` = the last
 * SUCCESSFUL refresh (staleness keys on it); `lastAttemptAt`/`lastError` record a
 * failed attempt durably WITHOUT disturbing `fetchedAt` or the arrays (D1).
 */
export const CatalogCacheSchema = z.object({
  fetchedAt: z.string(),
  tools: z.array(entrySchema),
  skills: z.array(entrySchema),
  subagents: z.array(subagentSchema),
  lastAttemptAt: z.string().optional(),
  lastError: z.string().optional(),
});
export type CatalogCache = z.infer<typeof CatalogCacheSchema>;

const BAKED: Catalog = {
  tools: [...BUILTIN_TOOLS],
  skills: [...BUILTIN_SKILLS],
  subagents: [...BUILTIN_SUBAGENTS],
};

let active: Catalog = BAKED;

/** The live catalog the parsers read on every scan. */
export function getCatalog(): Catalog {
  return active;
}

/** Replace the live catalog (startup cache init + a successful refresh). */
export function setCatalog(catalog: Catalog): void {
  active = catalog;
}

/** Reset to the committed seed — for hermetic tests. */
export function resetCatalog(): void {
  active = BAKED;
}

/** BUILTINS_SOURCE ends with "@ YYYY-MM-DD" — the committed seed's provenance date. */
export function bakedStampDate(): string | null {
  return /@ (\d{4}-\d{2}-\d{2})$/.exec(BUILTINS_SOURCE)?.[1] ?? null;
}

/** The committed seed's date as a 00:00-local epoch ms (0 when the stamp is unreadable). */
export function bakedStampMidnight(): number {
  const stamp = bakedStampDate();
  if (!stamp) return 0;
  const [y, m, d] = stamp.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) return 0;
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/**
 * Read + zod-validate the cache. GUI-quiet: an absent cache is normal (null,
 * silent); a corrupt/invalid one is logged to console/log and ignored (null) so
 * the baked module wins.
 */
export function readCache(path: string, logger: Logger): CatalogCache | null {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    return null; // absent cache — normal, silent
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    logger.warn(
      DiagnosticCode.BUILTINS_REFRESH_FAILED,
      'ignoring corrupt builtins cache (bad JSON)',
      {
        path,
      },
    );
    return null;
  }
  const parsed = CatalogCacheSchema.safeParse(json);
  if (!parsed.success) {
    logger.warn(
      DiagnosticCode.BUILTINS_REFRESH_FAILED,
      'ignoring invalid builtins cache (schema mismatch)',
      { path },
    );
    return null;
  }
  return parsed.data;
}

/** Atomically persist the cache (the app's own dir, never inside ~/.claude). */
export function writeCache(path: string, cache: CatalogCache): Promise<void> {
  return writeAtomic(path, JSON.stringify(cache, null, 2) + '\n');
}

/**
 * Seed the active catalog from the cache when it is newer than the committed
 * module (D1): last-success (`cache.fetchedAt`) vs the baked stamp (00:00 local
 * of its date). Newer wins, else the baked module stands. GUI-quiet on any cache
 * problem (readCache logs + returns null → baked wins).
 */
export function initCatalogFromCache(path: string, logger: Logger): void {
  const cache = readCache(path, logger);
  if (!cache) return;
  const cacheTime = Date.parse(cache.fetchedAt);
  if (!Number.isFinite(cacheTime) || cacheTime < bakedStampMidnight()) return;
  // The cache is schema-valid, but the schema can't express the content floors a
  // refresh enforces before writing (docs-catalog `parseCatalog`). Re-validate on
  // load so a truncated/hand-edited/older-floor cache can't silently swap in a
  // shrunken catalog (SPEC §11.1) — GUI-quiet, baked module wins.
  try {
    validateCatalog('tools', cache.tools, CATALOG_FLOORS.tools);
    validateCatalog('skills', cache.skills, CATALOG_FLOORS.skills);
    validateCatalog('subagents', cache.subagents, CATALOG_FLOORS.subagents);
  } catch (e) {
    logger.warn(
      DiagnosticCode.BUILTINS_REFRESH_FAILED,
      `ignoring under-floor builtins cache: ${e instanceof Error ? e.message : String(e)}`,
      { path },
    );
    return;
  }
  setCatalog({ tools: cache.tools, skills: cache.skills, subagents: cache.subagents });
}
