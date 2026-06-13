/**
 * Read a file for the editor: allowlist-checked, returns the raw (un-redacted)
 * content plus an authoritative `editable`/`reason` derived from the same write
 * allowlist used to enforce saves.
 */
import { stat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AllowRoots, CountText, FileDTO, Roots } from '../../shared/types.js';
import { AppError } from '../../shared/errors.js';
import { assertReadable, isWithin } from '../security/allowlist.js';
import { DIRS } from '../../shared/paths-spec.js';

export interface FileioDeps {
  allow: AllowRoots;
  roots: Roots;
  countTokens: CountText;
}

interface Editability {
  editable: boolean;
  reason?: string;
}

function pathEditability(real: string, deps: FileioDeps): Editability {
  const { allow, roots } = deps;
  const writable =
    allow.write.some((r) => isWithin(r, real)) && !allow.readonly.some((r) => isWithin(r, real));
  if (writable) return { editable: true };
  if (roots.managed && isWithin(roots.managed, real))
    return { editable: false, reason: 'Managed/enterprise file — read-only.' };
  if (isWithin(roots.claudeJson, real))
    return { editable: false, reason: 'Lives in ~/.claude.json (OAuth/app state) — display only.' };
  if (isWithin(join(roots.personal, DIRS.plugins), real))
    return { editable: false, reason: 'Plugin file — read-only.' };
  return { editable: false, reason: 'Read-only.' };
}

export async function safeRead(path: string, deps: FileioDeps): Promise<FileDTO> {
  const real = assertReadable(path, deps.allow);
  let st;
  try {
    st = await stat(real);
  } catch {
    // Allowlisted but absent: a first-class read — the editor opens blank and
    // Save creates the file (PUT already creates; D9). 404 stays for non-files.
    const { editable, reason } = pathEditability(real, deps);
    return {
      path: real,
      content: '',
      mtime: 0,
      editable,
      tokens: 0,
      missing: true,
      ...(reason !== undefined ? { reason } : {}),
    };
  }
  if (!st.isFile()) throw new AppError('NOT_FOUND', 404, 'Not a file.');

  const content = await readFile(real, 'utf8');
  const tokens = deps.countTokens(content, { path: real, mtime: st.mtimeMs });
  const { editable, reason } = pathEditability(real, deps);
  return {
    path: real,
    content,
    mtime: st.mtimeMs,
    editable,
    tokens,
    ...(reason !== undefined ? { reason } : {}),
  };
}
