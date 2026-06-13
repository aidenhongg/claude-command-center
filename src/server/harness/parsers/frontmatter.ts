/**
 * Frontmatter parsing via gray-matter, plus small type guards used across
 * parsers. `parseFrontmatter` may throw on invalid YAML — callers catch it and
 * degrade to a `parse-error` item (constraint #2).
 */
import matter from 'gray-matter';

export interface Frontmatter {
  data: Record<string, unknown>;
  body: string;
}

export function parseFrontmatter(text: string): Frontmatter {
  // Pass options to bypass gray-matter's global cache: it stores the file
  // BEFORE parsing, so after one YAML throw the same content "parses" clean
  // (data {}) on every later scan and the parse-error flag silently vanishes.
  const parsed = matter(text, {});
  return { data: (parsed.data ?? {}) as Record<string, unknown>, body: parsed.content };
}

export function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export function asString(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}
