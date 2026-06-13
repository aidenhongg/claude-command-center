/**
 * Codegen for the committed built-in catalog seed (ERRORS B10/B11): fetches the
 * official Claude Code docs (raw Markdown) and writes the pure-data module
 * `src/server/harness/parsers/generated/builtins.ts` — tools, bundled skills,
 * and built-in subagents, each with its doc-sourced description.
 *
 * THE MAINTAINER PATH (SPEC §11.1): run by a maintainer on Claude Code updates
 * via `npm run gen:builtins` — never part of `npm run build`. The parse/validate
 * logic lives in `src/server/harness/builtins/docs-catalog.ts` and is shared
 * verbatim with the runtime startup refresh (builtins/refresh.ts), so the seed
 * and a live refresh produce identical catalogs from identical docs. This script
 * only adds fetch + module rendering + drift reporting on top of it.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  DOCS_BASE,
  DOCS_PAGES,
  parseCatalog,
  type BuiltinEntry,
  type BuiltinSubagentEntry,
} from '../src/server/harness/builtins/docs-catalog.js';

const OUT_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../src/server/harness/parsers/generated/builtins.ts',
);

function emitEntries(entries: readonly BuiltinEntry[]): string {
  return [...entries]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => `  ${JSON.stringify(entry)},`)
    .join('\n');
}

function renderModule(
  tools: BuiltinEntry[],
  skills: BuiltinEntry[],
  subagents: BuiltinSubagentEntry[],
): string {
  const date = new Date().toISOString().slice(0, 10);
  return `/**
 * GENERATED FILE — do not edit. Regenerate with \`npm run gen:builtins\`
 * (scripts/gen-builtins.ts) on Claude Code updates. Source: the official docs
 * tables (tools-reference.md, commands.md, sub-agents.md). This module is the
 * SEED for the active catalog (server/harness/builtins/catalog.ts); the running
 * server may refresh it at startup from the same docs (SPEC §11.1, D1). The docs
 * are the *documented* surface, not a per-session guarantee (ERRORS B10/B11).
 */
export const BUILTINS_SOURCE = 'claude-docs (code.claude.com/docs/en) @ ${date}';

export interface BuiltinEntry {
  name: string;
  description: string;
}
export interface BuiltinSubagentEntry extends BuiltinEntry {
  model: string;
}

export const BUILTIN_TOOLS: readonly BuiltinEntry[] = [
${emitEntries(tools)}
];

export const BUILTIN_SKILLS: readonly BuiltinEntry[] = [
${emitEntries(skills)}
];

export const BUILTIN_SUBAGENTS: readonly BuiltinSubagentEntry[] = [
${emitEntries(subagents)}
];
`;
}

async function fetchPage(page: string): Promise<string> {
  const url = DOCS_BASE + page;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`);
  const text = await res.text();
  if (!text.trim()) throw new Error(`GET ${url}: empty body`);
  return text;
}

/** Names added/removed vs the previously committed module, for regen review. */
async function printDrift(lists: Record<string, BuiltinEntry[]>): Promise<void> {
  let previous: Record<string, readonly BuiltinEntry[] | undefined>;
  try {
    previous = (await import(pathToFileURL(OUT_PATH).href)) as Record<
      string,
      readonly BuiltinEntry[] | undefined
    >;
  } catch {
    console.log('no previous generated module — writing fresh');
    return;
  }
  for (const [exportName, entries] of Object.entries(lists)) {
    const before = new Set((previous[exportName] ?? []).map((e) => e.name));
    const now = new Set(entries.map((e) => e.name));
    const added = [...now].filter((n) => !before.has(n));
    const removed = [...before].filter((n) => !now.has(n));
    if (added.length) console.log(`${exportName} added: ${added.join(', ')}`);
    if (removed.length) console.log(`${exportName} removed: ${removed.join(', ')}`);
  }
}

async function main(): Promise<void> {
  const [toolsMd, commandsMd, subagentsMd] = await Promise.all(DOCS_PAGES.map(fetchPage));
  const { tools, skills, subagents } = parseCatalog({
    tools: toolsMd,
    commands: commandsMd,
    subagents: subagentsMd,
  });
  await printDrift({
    BUILTIN_TOOLS: tools,
    BUILTIN_SKILLS: skills,
    BUILTIN_SUBAGENTS: subagents,
  });
  await mkdir(dirname(OUT_PATH), { recursive: true });
  await writeFile(OUT_PATH, renderModule(tools, skills, subagents), 'utf8');
  console.log(
    `wrote ${OUT_PATH}: ${tools.length} tools, ${skills.length} skills, ${subagents.length} subagents`,
  );
}

const isDirectRun =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error: unknown) => {
    console.error(`gen-builtins failed: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  });
}
