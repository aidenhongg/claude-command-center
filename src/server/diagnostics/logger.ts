/**
 * The structured logger (constraint #2: fail loud, record it, keep going).
 * `warn`/`error` always print a tagged line to stderr (loud) AND push a
 * `Diagnostic` to a bounded ring buffer (surfaced via GET /api/diagnostics) AND,
 * if a file sink is configured (`--log-file`), append NDJSON. `info` produces
 * the same recorded Diagnostic but prints only in verbose mode — a record, not
 * an alarm (used for normal-but-noteworthy events like a stale project key).
 *
 * It NEVER logs file contents (SPEC §11.4): callers pass a message + small typed
 * detail only.
 */
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { WriteStream } from 'node:fs';
import type { Diagnostic } from '../../shared/types.js';
import { DiagnosticCode, makeDiagnostic } from './diagnostic.js';

export interface DiagOpts {
  path?: string;
  detail?: Record<string, unknown>;
}

export interface Logger {
  debug(message: string, detail?: Record<string, unknown>): void;
  info(code: DiagnosticCode, message: string, opts?: DiagOpts): Diagnostic;
  warn(code: DiagnosticCode, message: string, opts?: DiagOpts): Diagnostic;
  error(code: DiagnosticCode, message: string, opts?: DiagOpts): Diagnostic;
  /** Snapshot of the diagnostic ring buffer (most recent last). */
  recent(): Diagnostic[];
  close(): void;
}

export interface LoggerOptions {
  ringSize?: number;
  verbose?: boolean;
  /** Enable an NDJSON file sink at this path (`--log-file`). */
  filePath?: string | null;
  /** Injectable clock for deterministic tests. */
  clock?: () => string;
}

export function makeLogger(options: LoggerOptions = {}): Logger {
  const ringSize = options.ringSize ?? 500;
  const verbose = options.verbose ?? false;
  const clock = options.clock ?? (() => new Date().toISOString());
  const ring: Diagnostic[] = [];

  let sink: WriteStream | null = null;
  if (options.filePath) {
    try {
      mkdirSync(dirname(options.filePath), { recursive: true });
      sink = createWriteStream(options.filePath, { flags: 'a' });
    } catch {
      process.stderr.write(`[commandhub] WARN could not open log file ${options.filePath}\n`);
    }
  }

  function emit(
    severity: 'info' | 'warn' | 'error',
    code: DiagnosticCode,
    message: string,
    opts?: DiagOpts,
  ) {
    const diag = makeDiagnostic({
      code,
      severity,
      message,
      at: clock(),
      ...(opts?.path !== undefined ? { path: opts.path } : {}),
      ...(opts?.detail !== undefined ? { detail: opts.detail } : {}),
    });
    ring.push(diag);
    if (ring.length > ringSize) ring.shift();
    if (severity !== 'info' || verbose) {
      const where = diag.path ? ` (${diag.path})` : '';
      process.stderr.write(`[commandhub] ${severity.toUpperCase()} ${code} ${message}${where}\n`);
    }
    sink?.write(JSON.stringify(diag) + '\n');
    return diag;
  }

  return {
    debug(message, detail) {
      if (verbose)
        process.stderr.write(
          `[commandhub] DEBUG ${message}${detail ? ' ' + JSON.stringify(detail) : ''}\n`,
        );
    },
    info: (code, message, opts) => emit('info', code, message, opts),
    warn: (code, message, opts) => emit('warn', code, message, opts),
    error: (code, message, opts) => emit('error', code, message, opts),
    recent: () => ring.slice(),
    close: () => sink?.end(),
  };
}
