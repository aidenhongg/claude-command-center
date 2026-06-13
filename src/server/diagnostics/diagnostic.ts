/**
 * Diagnostic record factory + the closed set of diagnostic codes. A `Diagnostic`
 * never contains file contents (SPEC §11.4): only a code, message, optional path
 * and a small typed detail.
 */
import type { Diagnostic } from '../../shared/types.js';

export const DiagnosticCode = {
  /** A parser threw unexpectedly and was skipped (scan continued). */
  PARSER_CRASH: 'PARSER_CRASH',
  /** A single file failed to parse; it degraded to a `parse-error` item. */
  PARSE_ERROR: 'PARSE_ERROR',
  /** A parsed config shape had the wrong type (carries {expected, got}). */
  TYPE_MISMATCH: 'TYPE_MISMATCH',
  /** A file could not be read. */
  READ_ERROR: 'READ_ERROR',
  /** A SKILL.md nested deeper than skills/<name>/ — Claude Code won't load it. */
  MISPLACED_SKILL: 'MISPLACED_SKILL',
  /** A write failed at the IO layer. */
  WRITE_ERROR: 'WRITE_ERROR',
  /** An API request body/query failed validation. */
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  /** A path resolved outside the allowlist. */
  NOT_ALLOWED: 'NOT_ALLOWED',
  /** A write was rejected because the file changed on disk. */
  STALE: 'STALE',
  /** A JSON file failed to parse on save. */
  INVALID_JSON: 'INVALID_JSON',
  /** The token estimator fell back to chars/4. */
  TOKENIZER_FALLBACK: 'TOKENIZER_FALLBACK',
  /** A ~/.claude.json project key no longer exists on disk (skipped). */
  STALE_PROJECT: 'STALE_PROJECT',
  /** Case-variant duplicate project keys were collapsed to one canonical path. */
  CASE_DUPLICATE_PROJECT: 'CASE_DUPLICATE_PROJECT',
  /** An enabled plugin could not be resolved to an installed directory. */
  PLUGIN_UNRESOLVED: 'PLUGIN_UNRESOLVED',
  /** The home dir was listed as a project; scanning it would duplicate personal items. */
  HOME_PROJECT_SKIPPED: 'HOME_PROJECT_SKIPPED',
  /** A known project sits beneath a .claude-bearing ancestor dir (ERRORS B8): real
   *  sessions load those ancestor components, which the model doesn't represent. */
  NESTED_PROJECT: 'NESTED_PROJECT',
  /** No known project matches a ~/.claude/projects state dir — encoding may be wrong. */
  ENCODE_MISMATCH: 'ENCODE_MISMATCH',
  /** `autoMemoryDirectory` is set; v2 only scans the default memory location. */
  CUSTOM_MEMORY_DIR: 'CUSTOM_MEMORY_DIR',
  /** The file watcher could not start; live updates are off. */
  WATCH_UNAVAILABLE: 'WATCH_UNAVAILABLE',
  /** The built-in catalog was refreshed from the Claude Code docs at startup (D1). */
  BUILTINS_REFRESHED: 'BUILTINS_REFRESHED',
  /** A built-in-catalog refresh attempt failed (probe/fetch/parse/validate/write).
   *  GUI-quiet by design: logged + recorded in the cache, never in scan.diagnostics. */
  BUILTINS_REFRESH_FAILED: 'BUILTINS_REFRESH_FAILED',
  /** A file (or skill directory) was deleted via the API (backup retained). */
  FILE_DELETED: 'FILE_DELETED',
  /** A project was removed from ~/.claude.json's known-projects list (backup kept). */
  PROJECT_FORGOTTEN: 'PROJECT_FORGOTTEN',
  /** A toggle was rejected because the disable comes from a non-managed file. */
  TOGGLE_LOCKED: 'TOGGLE_LOCKED',
  /** "Show in file manager" failed to spawn the OS file browser. */
  REVEAL_FAILED: 'REVEAL_FAILED',
  /** An item-create request targeted a module with no backing file template. */
  NO_CREATE: 'NO_CREATE',
  /** An unexpected internal error reached the HTTP boundary. */
  INTERNAL: 'INTERNAL',
} as const;

export type DiagnosticCode = (typeof DiagnosticCode)[keyof typeof DiagnosticCode];

export interface DiagnosticInit {
  code: DiagnosticCode;
  severity: 'info' | 'warn' | 'error';
  message: string;
  path?: string;
  detail?: Record<string, unknown>;
  at: string;
}

/** Build a `Diagnostic`, omitting absent optional fields (exactOptionalPropertyTypes). */
export function makeDiagnostic(init: DiagnosticInit): Diagnostic {
  return {
    code: init.code,
    severity: init.severity,
    message: init.message,
    at: init.at,
    ...(init.path !== undefined ? { path: init.path } : {}),
    ...(init.detail !== undefined ? { detail: init.detail } : {}),
  };
}
