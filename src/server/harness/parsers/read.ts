/**
 * Filesystem read primitives for parsers. `safeReadText` NEVER throws on read
 * failure — it returns a discriminated result so parsers degrade to a
 * `parse-error` item instead of aborting the scan (constraint #2). `walkFiles`
 * (recursive) and `listChildDirs` (one level) are dependency-free enumerators
 * that tolerate missing directories.
 */
import { readFile, stat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export type ReadResult = { ok: true; text: string; mtime: number } | { ok: false; error: Error };

export type SafeReadFn = (absPath: string) => Promise<ReadResult>;

export const safeReadText: SafeReadFn = async (absPath) => {
  try {
    const [text, st] = await Promise.all([readFile(absPath, 'utf8'), stat(absPath)]);
    return { ok: true, text, mtime: st.mtimeMs };
  } catch (error) {
    return { ok: false, error: error as Error };
  }
};

/** Immediate subdirectories of `dir`. Missing dir → []. */
export async function listChildDirs(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter((e) => e.isDirectory()).map((e) => join(dir, e.name));
}

/** Recursively list files under `dir` matching `predicate`. Missing dir → []. */
export async function walkFiles(
  dir: string,
  predicate: (name: string) => boolean,
  depth = 0,
): Promise<string[]> {
  if (depth > 8) return [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await walkFiles(full, predicate, depth + 1)));
    } else if (entry.isFile() && predicate(entry.name)) {
      out.push(full);
    }
  }
  return out;
}
