/**
 * Timestamped backups under ~/.commandhub/backups (SPEC §8.2 step 3 / §8.3) —
 * never inside ~/.claude. Backups for one original path are grouped under a
 * length-bounded key (basename + path hash) so per-file retention and one-click
 * revert are simple; the newest ISO-named copy sorts last lexically. A directory
 * (a skill being deleted) is mirrored recursively so revert restores the whole
 * skill.
 */
import { mkdir, copyFile, cp, readdir, rm, stat } from 'node:fs/promises';
import { join, basename, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { BACKUP_RETENTION } from '../../shared/constants.js';

function keyFor(originalPath: string): string {
  const canonical = resolve(originalPath);
  const hash = createHash('sha1')
    .update(process.platform === 'win32' ? canonical.toLowerCase() : canonical)
    .digest('hex')
    .slice(0, 12);
  return `${basename(originalPath)}.${hash}`;
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

/**
 * Copy the current file (or directory, recursively) into the backup store, then
 * prune to the retention limit.
 */
export async function backupPath(originalPath: string, backupsDir: string): Promise<string> {
  const dir = join(backupsDir, keyFor(originalPath));
  await mkdir(dir, { recursive: true });
  const dest = join(dir, `${stamp()}__${basename(originalPath)}`);
  const st = await stat(originalPath);
  if (st.isDirectory()) await cp(originalPath, dest, { recursive: true });
  else await copyFile(originalPath, dest);
  await prune(dir, BACKUP_RETENTION);
  return dest;
}

/** Absolute path of the most recent backup for `originalPath`, or null. */
export async function latestBackup(
  originalPath: string,
  backupsDir: string,
): Promise<string | null> {
  const dir = join(backupsDir, keyFor(originalPath));
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return null;
  }
  const sorted = entries.sort().reverse();
  const newest = sorted[0];
  return newest ? join(dir, newest) : null;
}

async function prune(dir: string, keep: number): Promise<void> {
  const entries = (await readdir(dir)).sort().reverse();
  for (const stale of entries.slice(keep)) {
    await rm(join(dir, stale), { recursive: true, force: true });
  }
}
