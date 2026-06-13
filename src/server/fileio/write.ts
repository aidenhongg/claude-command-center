/**
 * Safe write/delete (SPEC §8.2), as sequences of typed steps that never throw
 * for expected failures — they return a discriminated `WriteResult` the route
 * maps to a status. Editability is enforced server-side here via the write
 * allowlist; the client `editable` flag is never trusted.
 */
import { stat, readFile, rm, cp, mkdir } from 'node:fs/promises';
import { join, basename, dirname } from 'node:path';
import type { FileDTO, WriteResult } from '../../shared/types.js';
import { FILES } from '../../shared/paths-spec.js';
import { AppError, isAppError } from '../../shared/errors.js';
import { assertWritable } from '../security/allowlist.js';
import { DiagnosticCode } from '../diagnostics/diagnostic.js';
import type { Logger } from '../diagnostics/logger.js';
import { validateByExtension } from './validate.js';
import { backupPath, latestBackup } from './backup.js';
import { writeAtomic } from './atomic.js';
import { safeRead, type FileioDeps } from './read.js';

export interface WriteDeps extends FileioDeps {
  backupsDir: string;
  logger: Logger;
}

export async function writeFile(
  path: string,
  content: string,
  expectedMtime: number,
  allowInvalid: boolean,
  deps: WriteDeps,
): Promise<WriteResult> {
  // 1. allowlist + editability (RO matrix is encoded in the write allowlist).
  let real: string;
  try {
    real = assertWritable(path, deps.allow);
  } catch (e) {
    if (isAppError(e)) return { ok: false, reason: 'not-allowed', message: e.message };
    throw e;
  }

  // 2. stale check against the mtime the editor opened with.
  let existed = true;
  try {
    const st = await stat(real);
    if (st.mtimeMs !== expectedMtime) {
      return {
        ok: false,
        reason: 'stale',
        message: 'File changed on disk since it was opened.',
        detail: { currentMtime: st.mtimeMs },
      };
    }
  } catch {
    existed = false; // new file
  }

  // 3. validate (blocking only for invalid JSON, unless explicitly overridden).
  const validation = validateByExtension(real, content);
  if (!validation.ok && validation.blocking && !allowInvalid) {
    deps.logger.warn(DiagnosticCode.INVALID_JSON, 'blocked save: invalid content', { path: real });
    return { ok: false, reason: 'invalid', message: validation.message ?? 'Invalid content.' };
  }

  // 4 + 5. backup (if it existed) then atomic write. A new file may also need
  // its parent dir (e.g. settings.local.json in a project with no .claude/);
  // the allowlist check already passed, so the dir is inside an allowed root.
  try {
    if (existed) await backupPath(real, deps.backupsDir);
    else await mkdir(dirname(real), { recursive: true });
    await writeAtomic(real, content);
  } catch (e) {
    deps.logger.error(DiagnosticCode.WRITE_ERROR, `write failed: ${(e as Error).message}`, {
      path: real,
    });
    return { ok: false, reason: 'io-error', message: 'Write failed.' };
  }

  // 6. recount tokens against the freshly written file.
  const after = await stat(real);
  const tokens = deps.countTokens(content, { path: real, mtime: after.mtimeMs });
  return { ok: true, mtime: after.mtimeMs, tokens };
}

/**
 * Delete a file (backup first). Deleting a skill's SKILL.md removes the whole
 * skill directory (recursively, mirrored into the backup store so revert
 * restores the entire skill). Every delete logs FILE_DELETED.
 */
export async function deletePath(path: string, deps: WriteDeps): Promise<{ deleted: string }> {
  const real = assertWritable(path, deps.allow);
  let st;
  try {
    st = await stat(real);
  } catch {
    throw new AppError('NOT_FOUND', 404, 'File not found.');
  }
  if (!st.isFile()) throw new AppError('NOT_FOUND', 404, 'Not a file.');

  // A SKILL.md is the entrypoint of a skill directory — the directory is the item.
  const target = basename(real) === FILES.skill ? dirname(real) : real;
  try {
    await backupPath(target, deps.backupsDir);
    await rm(target, { recursive: true, force: true });
  } catch (e) {
    deps.logger.error(DiagnosticCode.WRITE_ERROR, `delete failed: ${(e as Error).message}`, {
      path: target,
    });
    throw new AppError('IO_ERROR', 500, 'Delete failed.');
  }
  deps.logger.info(DiagnosticCode.FILE_DELETED, 'deleted (backup retained)', { path: target });
  return { deleted: target };
}

/**
 * Restore the most recent backup for a path (SPEC §8.3), then return a fresh
 * DTO. A directory backup (deleted skill) is restored recursively; the returned
 * DTO is its SKILL.md.
 */
export async function revertFile(path: string, deps: WriteDeps): Promise<FileDTO> {
  const real = assertWritable(path, deps.allow);
  // A SKILL.md is backed by two stores: its own file backups (saves) and its
  // skill directory's backups (deletes). Restore whichever is most recent —
  // the ISO-stamped basenames order across both stores.
  const candidates = basename(real) === FILES.skill ? [real, dirname(real)] : [real];
  let backup: string | null = null;
  for (const candidate of candidates) {
    const found = await latestBackup(candidate, deps.backupsDir);
    if (found && (!backup || basename(found) > basename(backup))) backup = found;
  }
  if (!backup) throw new AppError('NO_BACKUP', 404, 'No backup found for this file.');
  const st = await stat(backup);
  if (st.isDirectory()) {
    const target = basename(real) === FILES.skill ? dirname(real) : real;
    await rm(target, { recursive: true, force: true });
    await cp(backup, target, { recursive: true });
    return safeRead(join(target, FILES.skill), deps);
  }
  const content = await readFile(backup, 'utf8');
  await writeAtomic(real, content);
  return safeRead(real, deps);
}
