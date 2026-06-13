/**
 * Recover a project's real absolute path from its ~/.claude/projects/<enc> state
 * dir by reading the first `cwd` recorded in a session transcript.
 *
 * The state-dir encoding is lossy — every non-alphanumeric char becomes '-', and
 * SPEC §4 forbids decoding it — but each transcript line records the real working
 * directory verbatim, so one session file recovers the exact, correctly-cased
 * path. `cwd` is constant across a state dir's sessions (it IS the encoding
 * input), so the first file that yields one is sufficient — no sorting needed.
 *
 * Bounded by construction: at most MAX_FILES transcripts are opened and at most
 * MAX_BYTES are read from each, parsing only whole lines. Returns null when
 * nothing is recoverable (no .jsonl, unreadable, or no cwd within the window).
 * Never throws.
 *
 * Privacy (SPEC §11.4): extracts ONLY the `cwd` string — it never reads beyond
 * the byte window, and never logs or surfaces any transcript content.
 */
import { closeSync, openSync, readSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Transcript files to try before giving up (corrupt/empty files are skipped). */
const MAX_FILES = 8;
/** Bytes read per transcript — session metadata and `cwd` sit in the first lines. */
const MAX_BYTES = 128 * 1024;

export function recoverProjectPath(stateDir: string): string | null {
  let entries: string[];
  try {
    entries = readdirSync(stateDir);
  } catch {
    return null; // missing / unreadable state dir
  }
  let tried = 0;
  for (const name of entries) {
    if (!name.endsWith('.jsonl')) continue; // ignore memory/, workflows/, sub-dirs
    const cwd = firstCwd(join(stateDir, name));
    if (cwd !== null) return cwd;
    if (++tried >= MAX_FILES) break;
  }
  return null;
}

/** First string `cwd` in the file's leading MAX_BYTES (whole lines only), or null. */
function firstCwd(file: string): string | null {
  let fd: number;
  try {
    fd = openSync(file, 'r');
  } catch {
    return null;
  }
  try {
    const buf = Buffer.alloc(MAX_BYTES);
    const bytes = readSync(fd, buf, 0, MAX_BYTES, 0);
    if (bytes === 0) return null;
    let text = buf.toString('utf8', 0, bytes);
    const lastNl = text.lastIndexOf('\n');
    if (lastNl !== -1) text = text.slice(0, lastNl); // drop a trailing partial line
    for (const line of text.split('\n')) {
      if (!line.includes('"cwd"')) continue;
      try {
        const cwd = (JSON.parse(line) as { cwd?: unknown }).cwd;
        if (typeof cwd === 'string' && cwd.length > 0) return cwd;
      } catch {
        /* a non-JSON / partial line — keep scanning */
      }
    }
    return null;
  } finally {
    closeSync(fd);
  }
}
