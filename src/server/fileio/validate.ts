/**
 * Per-extension content validation (SPEC §8.2). JSON must parse — invalid JSON
 * BLOCKS the save (broken JSON silently breaks Claude Code) unless the caller
 * passes an explicit override. Markdown frontmatter is warn-only. `.js` is
 * warn-only; with no parser dependency in the budget we currently surface no
 * blocking JS check.
 */
import { extname } from 'node:path';
import matter from 'gray-matter';

export interface ValidationResult {
  ok: boolean;
  /** When true and not overridden, the write is blocked (422). */
  blocking: boolean;
  message?: string;
}

const OK: ValidationResult = { ok: true, blocking: false };

export function validateByExtension(path: string, content: string): ValidationResult {
  const ext = extname(path).toLowerCase();

  if (ext === '.json') {
    try {
      JSON.parse(content);
      return OK;
    } catch (e) {
      return { ok: false, blocking: true, message: `Invalid JSON: ${(e as Error).message}` };
    }
  }

  if (ext === '.md') {
    try {
      // {} bypasses gray-matter's pre-parse cache (a prior throw on the same
      // content would otherwise make this validation silently pass).
      matter(content, {});
      return OK;
    } catch (e) {
      return {
        ok: false,
        blocking: false,
        message: `Frontmatter warning: ${(e as Error).message}`,
      };
    }
  }

  // `.js` workflows and everything else: never block (warn-only by design).
  return OK;
}
