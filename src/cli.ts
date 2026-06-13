#!/usr/bin/env node
/**
 * Entrypoint: parse + validate args (fail loud, exit 2) → `openDashboard`
 * (single-instance reuse-or-start, D3) → print the URL → graceful shutdown on
 * SIGINT/SIGTERM. All server wiring lives in `server/start.ts`; the CLI is the
 * thin arg + signal shell around it (and the only place that writes to stdout).
 */
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { VERSION } from './server/version.js';
import { openDashboard } from './server/start.js';

const USAGE = `commandhub ${VERSION} — local Claude Code harness dashboard

Usage: commandhub [options]

Options:
  --project <path>   Also scan this folder as a project (and open its view)
  --port <n>         Listen on a fixed port (default: ephemeral)
  --no-open          Do not open the browser
  --no-watch         Disable live updates (file watcher is on by default)
  --no-docs-refresh  Never refresh the built-in catalog from the docs (stay strictly offline)
  --log-file         Write NDJSON diagnostics to ~/.commandhub/logs/
  --dev              Dev mode (skip token; for Vite proxy)
  -h, --help         Show this help
  -v, --version      Show version`;

const CliSchema = z.object({
  project: z.string().optional(),
  port: z.coerce.number().int().min(0).max(65535).optional(),
  noOpen: z.boolean().optional(),
  noWatch: z.boolean().optional(),
  noDocsRefresh: z.boolean().optional(),
  logFile: z.boolean().optional(),
  dev: z.boolean().optional(),
});

function fail(message: string): never {
  process.stderr.write(`error: ${message}\n\n${USAGE}\n`);
  process.exit(2);
}

async function main(): Promise<void> {
  let values: Record<string, unknown>;
  try {
    values = parseArgs({
      options: {
        project: { type: 'string' },
        port: { type: 'string' },
        'no-open': { type: 'boolean' },
        'no-watch': { type: 'boolean' },
        'no-docs-refresh': { type: 'boolean' },
        'log-file': { type: 'boolean' },
        dev: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
      allowPositionals: false,
    }).values;
  } catch (e) {
    fail((e as Error).message);
  }

  if (values['help']) {
    process.stdout.write(USAGE + '\n');
    return;
  }
  if (values['version']) {
    process.stdout.write(VERSION + '\n');
    return;
  }

  const parsed = CliSchema.safeParse({
    project: values['project'],
    port: values['port'],
    noOpen: values['no-open'],
    noWatch: values['no-watch'],
    noDocsRefresh: values['no-docs-refresh'],
    logFile: values['log-file'],
    dev: values['dev'],
  });
  if (!parsed.success) fail(parsed.error.issues.map((i) => i.message).join('; '));
  const opts = parsed.data;

  const handle = await openDashboard({
    project: opts.project,
    port: opts.port,
    noOpen: opts.noOpen,
    noWatch: opts.noWatch,
    noDocsRefresh: opts.noDocsRefresh,
    logFile: opts.logFile,
    dev: opts.dev,
  });

  process.stdout.write(
    `CommandHub ${handle.reused ? 'already running' : 'running'} at ${handle.url}\n`,
  );

  // A reused instance is owned by the original process; this launch just opened
  // the browser to it and can exit. A fresh server stays up until a signal.
  if (handle.reused) return;

  const shutdown = (): void => {
    void handle.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
