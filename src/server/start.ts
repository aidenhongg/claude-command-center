/**
 * Programmatic entry points (SPEC §2 / distribution). `startCommandHub` is the
 * primitive: resolve roots → mint a token → serve on 127.0.0.1 → start the
 * watcher → fire the gated docs refresh, returning a handle. `openDashboard`
 * wraps it with single-instance reuse (D3) and opens the browser. Both are pure
 * library calls — they write NOTHING to stdout (so the Claude Desktop MCP server
 * can call them without corrupting its stdio transport); the CLI does the
 * user-facing printing. All four distribution channels funnel through
 * `openDashboard`.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import open from 'open';
import { APP_DIR } from '../shared/paths-spec.js';
import { resolveRoots } from './harness/roots.js';
import { makeContext } from './context.js';
import { createServer } from './index.js';
import { makeBus, startWatcher, type Watcher } from './watch.js';
import { makeLogger } from './diagnostics/logger.js';
import { DiagnosticCode } from './diagnostics/diagnostic.js';
import { makeAppDir, logFilePath } from './appdir.js';
import { generateToken } from './security/token.js';
import { loadTokenizer } from './tokens/estimator.js';
import { initCatalogFromCache } from './harness/builtins/catalog.js';
import { refreshIfStale, defaultFetch, defaultProbe } from './harness/builtins/refresh.js';
import {
  dashboardUrl,
  instanceFilePath,
  probeHealthyInstance,
  removeInstance,
  writeInstance,
} from './instance.js';

export interface StartOptions {
  /** Also scan this folder as a project and make it the default view. */
  project?: string | undefined;
  /** Fixed port (default: ephemeral). Setting it opts out of single-instance reuse. */
  port?: number | undefined;
  /** Do not open the browser. */
  noOpen?: boolean | undefined;
  /** Disable the file watcher (live updates). */
  noWatch?: boolean | undefined;
  /** Never refresh the built-in catalog from the docs (strictly offline). */
  noDocsRefresh?: boolean | undefined;
  /** Write NDJSON diagnostics to ~/.commandhub/logs/. */
  logFile?: boolean | undefined;
  /** Dev mode (skip the session token for the Vite proxy; never records an instance). */
  dev?: boolean | undefined;
}

export interface CommandHubHandle {
  url: string;
  port: number;
  token: string;
  /** True when an already-running instance was reused (no new server started). */
  reused: boolean;
  close(): Promise<void>;
}

/** Start a server and return its handle. Does not open a browser or print. */
export async function startCommandHub(opts: StartOptions = {}): Promise<CommandHubHandle> {
  const appHome = join(homedir(), APP_DIR);
  const logger = makeLogger({
    verbose: Boolean(opts.dev),
    filePath: opts.logFile
      ? logFilePath(makeAppDir(appHome), new Date().toISOString().slice(0, 10))
      : null,
  });

  const resolve = (): ReturnType<typeof resolveRoots> =>
    resolveRoots({ project: opts.project, logger });
  const token = generateToken();
  const { count, usedFallback } = await loadTokenizer();
  if (usedFallback) {
    logger.warn(
      DiagnosticCode.TOKENIZER_FALLBACK,
      'gpt-tokenizer unavailable; using chars/4 estimate',
    );
  }

  const ctx = makeContext({
    roots: resolve(),
    token,
    logger,
    count,
    devMode: opts.dev ?? false,
    resolveRoots: resolve,
  });
  initCatalogFromCache(ctx.appDir.builtinsCache, logger);
  const bus = makeBus();
  const app = createServer(ctx, bus);

  let resolvePort!: (port: number) => void;
  const portReady = new Promise<number>((r) => (resolvePort = r));
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: opts.port ?? 0 }, (info) =>
    resolvePort(info.port),
  );
  const port = await portReady;
  const url = dashboardUrl(port, token);

  const watcher: Watcher | null = opts.noWatch ? null : await startWatcher(ctx, bus);

  // The only outbound traffic: gated, at-most-daily, fire-and-forget (D1).
  if (!opts.noDocsRefresh) {
    void refreshIfStale({
      ctx,
      bus,
      now: () => new Date(),
      fetch: defaultFetch,
      probe: defaultProbe,
    }).catch(() => undefined);
  }

  return {
    url,
    port,
    token,
    reused: false,
    close: () =>
      new Promise<void>((res, rej) => {
        void (async () => {
          try {
            if (watcher) await watcher.close();
            server.close((err) => (err ? rej(err) : res()));
            logger.close();
          } catch (e) {
            rej(e as Error);
          }
        })();
      }),
  };
}

/**
 * Single-instance-aware launch (D3): reuse a healthy recorded instance when one
 * exists (default launch only), else start fresh and record it. Opens the
 * browser unless `noOpen`/`dev`. Explicit `--port`/`--project` and `--dev` always
 * start fresh and never touch the singleton record.
 */
export async function openDashboard(opts: StartOptions = {}): Promise<CommandHubHandle> {
  const explicit = opts.port !== undefined || opts.project !== undefined;
  const singleton = !explicit && !opts.dev;
  const instancePath = instanceFilePath(makeAppDir(join(homedir(), APP_DIR)));
  const shouldOpen = !opts.noOpen && !opts.dev;

  if (singleton) {
    const existing = await probeHealthyInstance(instancePath);
    if (existing) {
      if (shouldOpen) await open(existing.url).catch(() => undefined);
      return {
        url: existing.url,
        port: existing.rec.port,
        token: existing.rec.token,
        reused: true,
        close: () => Promise.resolve(),
      };
    }
  }

  const handle = await startCommandHub({ ...opts, noOpen: true });
  if (singleton) {
    writeInstance(instancePath, {
      port: handle.port,
      token: handle.token,
      pid: process.pid,
      startedAt: new Date().toISOString(),
    });
  }
  if (shouldOpen) await open(handle.url).catch(() => undefined);

  return {
    ...handle,
    close: async () => {
      if (singleton) removeInstance(instancePath);
      await handle.close();
    },
  };
}
