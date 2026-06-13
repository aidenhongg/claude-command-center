/**
 * Single-instance reuse (SPEC §11 / D3). A normal launch records
 * `~/.commandhub/instance.json` after it listens; a later default launch
 * health-checks that record (via the unauthenticated `GET /api/health`) and, if
 * a live CommandHub answers, re-opens the recorded tokened URL instead of
 * stacking a second server. The token at rest shares the trust domain of the
 * backups/logs already in `~/.commandhub`. Never written in `--dev`.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { SESSION_TOKEN_QUERY } from '../shared/constants.js';
import type { AppDir } from './appdir.js';

export const InstanceSchema = z.object({
  port: z.number().int().positive(),
  token: z.string().min(1),
  pid: z.number().int().positive(),
  startedAt: z.string(),
});
export type InstanceRecord = z.infer<typeof InstanceSchema>;

export function instanceFilePath(appDir: AppDir): string {
  return join(appDir.root, 'instance.json');
}

/** The tokened dashboard URL for a recorded instance. */
export function dashboardUrl(port: number, token: string): string {
  return `http://127.0.0.1:${port}/?${SESSION_TOKEN_QUERY}=${token}`;
}

export function readInstance(path: string): InstanceRecord | null {
  try {
    const parsed = InstanceSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null; // absent or malformed — treat as no instance
  }
}

export function writeInstance(path: string, rec: InstanceRecord): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(rec, null, 2));
}

export function removeInstance(path: string): void {
  try {
    rmSync(path, { force: true });
  } catch {
    /* best-effort cleanup */
  }
}

/**
 * Resolve a recorded instance to a reusable URL, or null. A record that fails
 * its health check is stale (crashed without cleanup) — it is removed and
 * treated as absent so the caller starts fresh.
 */
export async function probeHealthyInstance(
  path: string,
): Promise<{ rec: InstanceRecord; url: string } | null> {
  const rec = readInstance(path);
  if (!rec) return null;
  if (!(await isHealthy(rec.port))) {
    removeInstance(path);
    return null;
  }
  return { rec, url: dashboardUrl(rec.port, rec.token) };
}

async function isHealthy(port: number): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: ctrl.signal });
    if (!res.ok) return false;
    const body = (await res.json()) as { app?: unknown };
    return body.app === 'commandhub';
  } catch {
    return false; // unreachable / not us / timed out
  } finally {
    clearTimeout(timer);
  }
}
