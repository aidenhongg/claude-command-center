/**
 * Live updates (edit #9): a chokidar watcher over every scanned root, debounced
 * into `scan-changed` events on a tiny pub/sub bus the SSE route subscribes to.
 * On by default (`--no-watch` opts out). A ~/.claude.json change re-resolves the
 * roots (new/removed projects) before broadcasting. Transcript churn under
 * ~/.claude/projects is ignored — only the memory/ and workflows/ state subtrees
 * matter there. Chokidar failure (possible on OneDrive paths) degrades to a
 * WATCH_UNAVAILABLE diagnostic + `bus.available = false`; the SSE hello event
 * tells the client to show "live updates off". Never a crash.
 */
import { dirname, join, relative, resolve, sep } from 'node:path';
import type { ServerContext } from './context.js';
import { DiagnosticCode } from './diagnostics/diagnostic.js';
import { FILES, PERSONAL_DIR, STATE } from '../shared/paths-spec.js';
import { ancestorClaudeMdFiles } from './harness/paths.js';

export interface WatchBus {
  /** Whether a watcher is actually running (false when --no-watch or failed). */
  available: boolean;
  subscribe(fn: () => void): () => void;
  publish(): void;
}

export function makeBus(): WatchBus {
  const subs = new Set<() => void>();
  return {
    available: false,
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    publish() {
      for (const fn of subs) fn();
    },
  };
}

export interface Watcher {
  close(): Promise<void> | void;
}

function watchPaths(ctx: ServerContext): string[] {
  const r = ctx.roots;
  const paths = [r.personal, r.claudeJson];
  if (r.managed) paths.push(r.managed);
  for (const p of r.projects) {
    paths.push(
      join(p, PERSONAL_DIR),
      join(p, FILES.claudeMd),
      join(p, FILES.claudeLocalMd),
      join(p, FILES.mcp),
    );
  }
  // The home-as-project ROOT files load in a home-cwd session (B15/D4); the
  // <home>/.claude tree is already covered by r.personal. Exact file watches.
  if (r.homeProject) {
    paths.push(
      join(r.homeProject, FILES.claudeMd),
      join(r.homeProject, FILES.claudeLocalMd),
      join(r.homeProject, FILES.mcp),
    );
  }
  // Ancestor CLAUDE.md files load in real sessions too — exact file watches only.
  paths.push(...new Set(ancestorClaudeMdFiles(r).map((f) => f.path)));
  return paths;
}

/**
 * Personal-root subtrees a live Claude session rewrites constantly but which are
 * not config we scan (ERRORS B4) — first path segment under ~/.claude.
 */
const NON_CONFIG_CHURN = new Set<string>([
  STATE.todos,
  STATE.fileHistory,
  STATE.sessionEnv,
  STATE.shellSnapshots,
  STATE.pasteCache,
]);
/** Plus this exact file at the personal root (the session history log). */
const CHURN_FILE = STATE.history;

/**
 * Paths to keep the watcher off — pure session churn, never config:
 * (a) ~/.claude/projects/<enc>/<anything but memory|workflows> (transcripts), and
 * (b) the B4 non-config subtrees + history.jsonl at the personal root.
 * Without (b), every keystroke-driven write under todos/file-history/… while a
 * Claude session is live would loop a debounced full rescan for nothing.
 */
export function ignoredPaths(personalRoot: string, stateRoot: string): (path: string) => boolean {
  return (path) => {
    const relPersonal = relative(personalRoot, path);
    if (relPersonal !== '' && !relPersonal.startsWith('..')) {
      const seg0 = relPersonal.split(sep)[0];
      if (seg0 !== undefined && NON_CONFIG_CHURN.has(seg0)) return true;
      if (relPersonal === CHURN_FILE) return true;
    }
    const rel = relative(stateRoot, path);
    if (rel === '' || rel.startsWith('..')) return false; // not under projects/
    const segs = rel.split(sep);
    if (segs.length <= 1) return false; // projects/<enc> itself
    return segs[1] !== STATE.memory && segs[1] !== STATE.workflows;
  };
}

export async function startWatcher(
  ctx: ServerContext,
  bus: WatchBus,
  opts: { debounceMs?: number } = {},
): Promise<Watcher> {
  try {
    const chokidar = await import('chokidar');
    const stateRoot = join(ctx.roots.personal, STATE.projects);
    const watcher = chokidar.default.watch(watchPaths(ctx), {
      ignoreInitial: true,
      depth: 8,
      ignored: ignoredPaths(ctx.roots.personal, stateRoot),
    });
    const claudeJson = resolve(ctx.roots.claudeJson).toLowerCase();
    const stateRootLc = resolve(stateRoot).toLowerCase();
    let timer: NodeJS.Timeout | null = null;
    let rootsDirty = false;
    watcher.on('all', (_event, path) => {
      const abs = resolve(path);
      if (abs.toLowerCase() === claudeJson) rootsDirty = true;
      // A new/removed direct child of ~/.claude/projects is a new/removed project
      // (state-dir enumeration, SPEC §4.1) — re-resolve so it appears/disappears
      // live, not only when ~/.claude.json happens to be rewritten too.
      if (dirname(abs).toLowerCase() === stateRootLc) rootsDirty = true;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (rootsDirty) {
          rootsDirty = false;
          ctx.refreshRoots();
          watcher.add(watchPaths(ctx)); // idempotent — picks up new projects
        }
        bus.publish();
      }, opts.debounceMs ?? 400);
    });
    watcher.on('error', (e) =>
      ctx.logger.warn(DiagnosticCode.WATCH_UNAVAILABLE, `watcher error: ${(e as Error).message}`),
    );
    bus.available = true;
    return {
      close: () => {
        if (timer) clearTimeout(timer);
        return watcher.close();
      },
    };
  } catch (e) {
    ctx.logger.warn(
      DiagnosticCode.WATCH_UNAVAILABLE,
      `live updates off — watcher failed to start: ${(e as Error).message}`,
    );
    bus.available = false;
    return { close: () => undefined };
  }
}
