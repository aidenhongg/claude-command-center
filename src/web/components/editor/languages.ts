/** Map a file path to a CodeMirror language extension by extension. */
import type { Extension } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { javascript } from '@codemirror/lang-javascript';

export function languageForPath(path: string): Extension | null {
  const p = path.toLowerCase();
  if (p.endsWith('.md')) return markdown();
  if (p.endsWith('.json')) return json();
  if (p.endsWith('.js') || p.endsWith('.mjs') || p.endsWith('.cjs')) return javascript();
  if (p.endsWith('.yaml') || p.endsWith('.yml')) return yaml();
  return null;
}
