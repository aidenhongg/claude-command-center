/**
 * The startup built-in-catalog refresh (D1, SPEC §11.1). The ONLY outbound
 * traffic in the running server, attempted at most once per server start and
 * only when ALL gates pass, evaluated in order:
 *
 *   (a) --no-docs-refresh not given        (the call-site guard in cli.ts)
 *   (b) staleness: last SUCCESS < yesterday-noon local (cache.fetchedAt, else
 *       the committed seed's BUILTINS_SOURCE date at 00:00 local)
 *   (c) connectivity: a bounded reachability probe of the docs host
 *
 * On all-pass it fetches the three docs pages, parse+validates them (the same
 * loud failure modes as the codegen — a restructured/shrunken page NEVER
 * replaces the catalog), atomically writes the cache, swaps the live catalog,
 * and publishes one SSE tick (client refetches → the GUI shows the fresh catalog
 * DATA, not a notification).
 *
 * Failure handling (D1, the user-decided exception to the loud-GUI norm): any
 * failure — probe, fetch, parse, validation, write — is written to the CONSOLE
 * (logger stderr) and recorded durably in the CACHE (`lastAttemptAt`/`lastError`,
 * never touching `fetchedAt` or the arrays) + the NDJSON log when --log-file is
 * on. It is NEVER surfaced in the GUI: this runs OUTSIDE scan(), so its
 * diagnostics never enter scan.diagnostics (the only thing the ⚠ badge counts),
 * and no SSE/error event is pushed. GUI-quiet, not silent — every failure logs.
 */
import { setTimeout as nodeSetTimeout, clearTimeout as nodeClearTimeout } from 'node:timers';
import type { ServerContext } from '../../context.js';
import type { WatchBus } from '../../watch.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import { DOCS_BASE, DOCS_ORIGIN, DOCS_PAGES, parseCatalog } from './docs-catalog.js';
import {
  readCache,
  writeCache,
  setCatalog,
  bakedStampMidnight,
  type CatalogCache,
} from './catalog.js';

/**
 * A `fetch`-like (already-awaited text) so tests stay hermetic and offline.
 * `url` is the FINAL response URL after any redirects (production sets it from
 * `Response.url`); when omitted it is treated as the requested URL (same origin).
 */
export type FetchLike = (
  url: string,
) => Promise<{ ok: boolean; status: number; text: string; url?: string }>;
/** A reachability probe → true when the docs host answered (any HTTP status). */
export type ProbeLike = (url: string) => Promise<boolean>;

export interface RefreshDeps {
  ctx: ServerContext;
  bus: Pick<WatchBus, 'publish'>;
  /** Injectable clock (tests pin it; staleness math is local-time). */
  now: () => Date;
  fetch: FetchLike;
  probe: ProbeLike;
}

const PROBE_TIMEOUT_MS = 4000;
const FETCH_TIMEOUT_MS = 10_000;
/**
 * Hard cap on a fetched docs page. Each real page is tens of KB; this bounds a
 * compromised/MITM host from streaming an effectively unbounded body within the
 * timeout and exhausting memory (the timeout bounds time, not bytes).
 */
const MAX_FETCH_BYTES = 5_000_000;

export async function refreshIfStale(deps: RefreshDeps): Promise<void> {
  const { ctx, bus, now } = deps;
  const log = ctx.logger;
  const cachePath = ctx.appDir.builtinsCache;
  const cache = readCache(cachePath, log);

  // Gate (b): staleness — skip when the last SUCCESS is at/after yesterday noon.
  if (lastSuccessTime(cache) >= yesterdayNoon(now()).getTime()) {
    log.debug('builtins refresh: catalog fresh (last success ≥ yesterday noon) — skipping');
    return;
  }

  // Gate (c): connectivity — a poor/absent connection is an offline skip, not a
  // failure: console/log line only, no fetch attempts, values stay as-is.
  if (!(await deps.probe(DOCS_BASE).catch(() => false))) {
    log.debug('builtins refresh: docs host unreachable — offline skip');
    return;
  }

  try {
    const pages = await fetchPages(deps.fetch);
    const catalog = parseCatalog(pages); // loud failure on a restructured/shrunken page
    await writeCache(cachePath, { fetchedAt: now().toISOString(), ...catalog });
    setCatalog(catalog);
    bus.publish(); // SSE tick → client refetches → GUI reflects the fresh catalog DATA
    log.info(
      DiagnosticCode.BUILTINS_REFRESHED,
      `built-in catalog refreshed from docs: ${catalog.tools.length} tools, ` +
        `${catalog.skills.length} skills, ${catalog.subagents.length} subagents`,
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await recordFailure(cachePath, cache, now().toISOString(), message);
    // GUI-quiet (D1): warn → console + ring + NDJSON, never scan.diagnostics/SSE.
    log.warn(DiagnosticCode.BUILTINS_REFRESH_FAILED, `built-in catalog refresh failed: ${message}`);
  }
}

function lastSuccessTime(cache: CatalogCache | null): number {
  if (cache) {
    const t = Date.parse(cache.fetchedAt);
    if (Number.isFinite(t)) return t;
  }
  return bakedStampMidnight(); // no/invalid cache → the committed seed's date governs
}

function yesterdayNoon(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0, 0);
}

/**
 * Durably record a failed attempt WITHOUT touching `fetchedAt` or the catalog
 * arrays — only meaningful when a prior cache exists to preserve (a fresh-install
 * failure is console/log-only and retried on the next startup). Best-effort: a
 * failed cache write must not itself escape.
 */
async function recordFailure(
  cachePath: string,
  cache: CatalogCache | null,
  lastAttemptAt: string,
  lastError: string,
): Promise<void> {
  if (!cache) return;
  try {
    await writeCache(cachePath, { ...cache, lastAttemptAt, lastError });
  } catch {
    /* best-effort durable record */
  }
}

async function fetchPages(
  fetch: FetchLike,
): Promise<{ tools: string; commands: string; subagents: string }> {
  // DOCS_PAGES is a fixed [tools, commands, subagents] tuple — fetch them by
  // position so the result is a typed triple, not a widened string[].
  const [tools, commands, subagents] = await Promise.all([
    fetchPage(fetch, DOCS_PAGES[0]),
    fetchPage(fetch, DOCS_PAGES[1]),
    fetchPage(fetch, DOCS_PAGES[2]),
  ]);
  return { tools, commands, subagents };
}

async function fetchPage(fetch: FetchLike, page: string): Promise<string> {
  const url = DOCS_BASE + page;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`);
  // A redirect must not steer ingestion off the docs origin (SPEC §11.1).
  const finalUrl = res.url ?? url;
  if (originOf(finalUrl) !== DOCS_ORIGIN) {
    throw new Error(`GET ${url}: cross-origin redirect to ${finalUrl}`);
  }
  if (!res.text.trim()) throw new Error(`GET ${url}: empty body`);
  return res.text;
}

/** Origin of a URL, or a sentinel that can never equal DOCS_ORIGIN if unparseable. */
function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '\0invalid';
  }
}

/**
 * Production connectivity probe: HEAD the docs host, falling back to a GET if the
 * host rejects HEAD; any HTTP response (even 4xx/5xx) means reachable. Bounded by
 * a short timeout — a hang counts as unreachable (offline skip).
 */
export async function defaultProbe(url: string): Promise<boolean> {
  const attempt = async (method: 'HEAD' | 'GET'): Promise<boolean> => {
    const ctrl = new AbortController();
    const timer = nodeSetTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
    try {
      await fetch(url, { method, signal: ctrl.signal, redirect: 'follow' });
      if (method === 'GET') ctrl.abort(); // got headers; don't stream the body
      return true; // the fetch resolved at all ⇒ host reachable (any HTTP status)
    } catch {
      return false;
    } finally {
      nodeClearTimeout(timer);
    }
  };
  return (await attempt('HEAD')) || attempt('GET');
}

/** Production fetch: one docs page with a bounded timeout AND a bounded size. */
export async function defaultFetch(
  url: string,
): Promise<{ ok: boolean; status: number; text: string; url: string }> {
  const ctrl = new AbortController();
  const timer = nodeSetTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow' });
    // Only a success body is parsed; never buffer a (possibly huge) error body.
    const text = res.ok ? await readCapped(res, ctrl) : '';
    return { ok: res.ok, status: res.status, text, url: res.url };
  } finally {
    nodeClearTimeout(timer);
  }
}

/** Read a response body into text, aborting if it exceeds MAX_FETCH_BYTES. */
async function readCapped(res: Response, ctrl: AbortController): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return res.text(); // no stream (e.g. empty body) — nothing to cap
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_FETCH_BYTES) {
      ctrl.abort(); // stop streaming; refreshIfStale's catch keeps the seed
      throw new Error(`response exceeds ${MAX_FETCH_BYTES} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
