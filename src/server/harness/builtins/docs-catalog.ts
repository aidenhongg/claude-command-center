/**
 * Pure docs→catalog logic (ERRORS B10/B11), extracted verbatim from the codegen
 * so BOTH the maintainer codegen (scripts/gen-builtins.ts) and the runtime
 * startup refresh (builtins/refresh.ts) parse the official docs identically. No
 * fs, no network here — callers inject the fetched page text. The committed
 * `parsers/generated/builtins.ts` is the SEED; the runtime may replace it from a
 * fresh fetch (SPEC §11.1: the only outbound traffic, at-most-daily, at startup).
 *
 * Every parse is validated before it is accepted: structure drift in a docs page
 * (missing table, malformed row, shrunken list, bad name, empty description)
 * throws with the offending context — the catalog is never silently emptied or
 * truncated, in the codegen OR the runtime refresh.
 */

export interface BuiltinEntry {
  name: string;
  description: string;
}
export interface BuiltinSubagentEntry extends BuiltinEntry {
  model: string;
}

/** The full built-in catalog: tools + bundled skills + built-in subagent types. */
export interface Catalog {
  tools: BuiltinEntry[];
  skills: BuiltinEntry[];
  subagents: BuiltinSubagentEntry[];
}

export const DOCS_BASE = 'https://code.claude.com/docs/en/';

/**
 * The only origin the refresh may ingest from. The fetch follows redirects (a
 * benign trailing-slash / normalization 301 on the real host is fine), but the
 * FINAL response URL must still be this origin — a cross-origin redirect (a
 * compromised host or MITM steering ingestion elsewhere) is rejected as a loud
 * failure that keeps the seed (SPEC §11.1).
 */
export const DOCS_ORIGIN = new URL(DOCS_BASE).origin;

/** The three docs pages parsed, in [tools, commands, subagents] order. */
export const DOCS_PAGES = ['tools-reference.md', 'commands.md', 'sub-agents.md'] as const;

/**
 * Content floors — fewer entries than this means the page restructured or
 * legitimately shrank, and EITHER way the catalog must NOT be silently replaced
 * (SPEC §11.1: a shrunken page never swaps the live catalog GUI-quietly). Set
 * just under the committed seed counts (41 tools / 15 skills / 5 subagents @
 * 2026-06-12), so ordinary docs attrition trips a loud failure that keeps the
 * seed and forces a maintainer to re-run `gen:builtins` (and consciously lower a
 * floor if Claude Code really removed something). Floors trailing the real count
 * by a wide margin would defeat the only guard the GUI-quiet refresh has.
 */
export const CATALOG_FLOORS = { tools: 38, skills: 13, subagents: 5 } as const;

/**
 * Bundled-skill selection rule (ERRORS B10): rows of the commands.md table tagged
 * **[Skill]** / **[Workflow]**, PLUS these untagged rows — commands the docs
 * classify as plain commands but which load as skills in real sessions (verified
 * live 2026-06-10). Only the SELECTION is curated; names and descriptions still
 * come from the docs table, and a name missing from the table fails the parse
 * (forced review). Runtime-only skills with no docs presence (`update-config`,
 * `keybindings-help`) are deliberately NOT listed.
 */
export const EXTRA_SKILL_COMMANDS: readonly string[] = [
  'review',
  'security-review',
  'init',
  'schedule',
];

/**
 * Docs subagent name → canonical runtime spelling, for the one case where the
 * docs present a name in non-canonical casing: the `General-purpose` tab title
 * vs the live `general-purpose` that `Agent(<name>)` deny rules and collision
 * tagging key on. Descriptions/models always stay docs-sourced. A key the docs
 * no longer carry FAILS the parse (forced review) — delete the stale entry then.
 */
const SUBAGENT_DOCS_TO_RUNTIME: Record<string, string> = {
  'General-purpose': 'general-purpose',
};

const NAME_RE = /^[A-Za-z][A-Za-z0-9._-]*$/;

/**
 * Hard cap on a cleaned description. The real docs descriptions are one short
 * sentence (≤162 chars in the committed seed), so this never alters legitimate
 * output — it bounds a poisoned/compromised docs page (SPEC §11.1) from
 * injecting a multi-kilobyte string into the cached catalog and the GUI.
 */
const MAX_DESCRIPTION_CHARS = 300;

/**
 * One-line GUI description from a docs cell: drop MDX comment blocks
 * (min-version / plan-availability annotations), unwrap links, strip emphasis
 * markers, then keep the first sentence that is not pure docs navigation
 * ("See …"), capped at MAX_DESCRIPTION_CHARS.
 */
export function cleanDescription(raw: string): string {
  const text = raw
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\\\|/g, '|')
    .replace(/\s+/g, ' ')
    .trim();
  const sentences = text.split(/(?<=\.)\s+/).filter((s) => !/^See /.test(s));
  const first = (sentences[0] ?? '').trim();
  return first.length > MAX_DESCRIPTION_CHARS
    ? first.slice(0, MAX_DESCRIPTION_CHARS).trimEnd() + '…'
    : first;
}

/** Split a markdown table row into trimmed cells, honoring `\|` escapes. */
function splitRow(line: string): string[] {
  const parts = line.trim().split(/(?<!\\)\|/);
  return parts.slice(1, -1).map((cell) => cell.trim());
}

/** Rows of the table whose header matches, with a fixed expected cell count. */
function tableRows(md: string, header: RegExp, cellCount: number, label: string): string[][] {
  const lines = md.split('\n');
  const headerIdx = lines.findIndex((l) => header.test(l.trim()));
  if (headerIdx === -1) throw new Error(`${label}: table header not found — page restructured?`);
  const rows: string[][] = [];
  for (let i = headerIdx + 2; i < lines.length; i++) {
    const line = lines[i];
    if (line === undefined || !line.trim().startsWith('|')) break;
    const cells = splitRow(line);
    if (cells.length !== cellCount) {
      throw new Error(`${label}: expected ${cellCount} cells, got ${cells.length}: ${line}`);
    }
    rows.push(cells);
  }
  if (rows.length === 0) throw new Error(`${label}: table has no rows`);
  return rows;
}

/** tools-reference.md → the full `| Tool | Description | Permission Required |` table. */
export function parseToolsTable(md: string): BuiltinEntry[] {
  const rows = tableRows(
    md,
    /^\|\s*Tool\s*\|\s*Description\s*\|\s*Permission Required\s*\|$/,
    3,
    'tools-reference.md',
  );
  return rows.map((cells) => ({
    name: (cells[0] ?? '').replace(/`/g, '').trim(),
    description: cleanDescription(cells[1] ?? ''),
  }));
}

const SKILL_MARKER_RE = /^\*\*\[(?:Skill|Workflow)\]\([^)]*\)\.\*\*\s*/;

/**
 * commands.md → bundled skills: rows whose Purpose starts (after any leading
 * MDX comment) with the **[Skill]** / **[Workflow]** marker, plus the
 * EXTRA_SKILL_COMMANDS rows. Throws if a listed extra has no row.
 */
export function parseBundledSkills(md: string): BuiltinEntry[] {
  const rows = tableRows(md, /^\|\s*Command\s*\|\s*Purpose\s*\|$/, 2, 'commands.md');
  const byName = new Map<string, BuiltinEntry>();
  for (const cells of rows) {
    const command = cells[0] ?? '';
    const purpose = cells[1] ?? '';
    const nameMatch = /^\/([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(command.replace(/`/g, '').trim());
    const name = nameMatch?.[1];
    if (name === undefined) continue; // prose or non-command row
    const body = purpose.replace(/^(?:\s*\{\/\*[\s\S]*?\*\/\}\s*)*/, '');
    const tagged = SKILL_MARKER_RE.test(body);
    if (!tagged && !EXTRA_SKILL_COMMANDS.includes(name)) continue;
    if (!byName.has(name)) {
      byName.set(name, {
        name,
        description: cleanDescription(body.replace(SKILL_MARKER_RE, '')),
      });
    }
  }
  const missing = EXTRA_SKILL_COMMANDS.filter((name) => !byName.has(name));
  if (missing.length > 0) {
    throw new Error(
      `commands.md: EXTRA_SKILL_COMMANDS not found in the table: ${missing.join(', ')} — ` +
        'the docs dropped or renamed them; review the supplement list',
    );
  }
  return [...byName.values()];
}

/**
 * sub-agents.md §Built-in subagents → the named `<Tab>` blocks (first paragraph
 * = description, `**Model**:` bullet = model) plus the "Other" tab's
 * `| Agent | Model | When Claude uses it |` table. Names are normalized to
 * runtime spellings via SUBAGENT_DOCS_TO_RUNTIME; a map key the docs no longer
 * carry throws (stale rename — review the map).
 */
export function parseBuiltinSubagents(md: string): BuiltinSubagentEntry[] {
  const sectionStart = md.indexOf('## Built-in subagents');
  if (sectionStart === -1) {
    throw new Error('sub-agents.md: "## Built-in subagents" section not found');
  }
  const after = md.slice(sectionStart);
  const sectionEnd = after.indexOf('\n## ');
  const section = sectionEnd === -1 ? after : after.slice(0, sectionEnd);

  const staleRenames = new Set(Object.keys(SUBAGENT_DOCS_TO_RUNTIME));
  const runtimeName = (docsName: string): string => {
    staleRenames.delete(docsName);
    return SUBAGENT_DOCS_TO_RUNTIME[docsName] ?? docsName;
  };

  const entries: BuiltinSubagentEntry[] = [];
  const tabRe = /<Tab title="([^"]+)">([\s\S]*?)<\/Tab>/g;
  for (const match of section.matchAll(tabRe)) {
    const title = match[1] ?? '';
    const body = match[2] ?? '';
    if (title === 'Other') {
      const rows = tableRows(
        body,
        /^\|\s*Agent\s*\|\s*Model\s*\|\s*When Claude uses it\s*\|$/,
        3,
        'sub-agents.md (Other tab)',
      );
      for (const cells of rows) {
        entries.push({
          name: runtimeName((cells[0] ?? '').replace(/`/g, '').trim()),
          description: cleanDescription(cells[2] ?? ''),
          model: cleanDescription(cells[1] ?? ''),
        });
      }
      continue;
    }
    const firstLine = body
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0);
    const modelMatch = /^\s*\*\s+\*\*Model\*\*:\s*(.+)$/m.exec(body);
    if (!firstLine || !modelMatch) {
      throw new Error(`sub-agents.md: tab "${title}" missing description or Model bullet`);
    }
    entries.push({
      name: runtimeName(title),
      description: cleanDescription(firstLine),
      model: cleanDescription(modelMatch[1] ?? ''),
    });
  }
  if (entries.length === 0) throw new Error('sub-agents.md: no <Tab> blocks found in section');
  if (staleRenames.size > 0) {
    throw new Error(
      `sub-agents.md: SUBAGENT_DOCS_TO_RUNTIME keys not found in the docs: ` +
        `${[...staleRenames].join(', ')} — the docs caught up or restructured; ` +
        'delete the stale rename(s) and re-verify with the oracle',
    );
  }
  return entries;
}

/** Content validation — floors catch a silently restructured page. */
export function validateCatalog(label: string, entries: BuiltinEntry[], floor: number): void {
  if (entries.length < floor) {
    throw new Error(`${label}: only ${entries.length} entries (expected ≥ ${floor})`);
  }
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!NAME_RE.test(entry.name)) throw new Error(`${label}: invalid name '${entry.name}'`);
    if (seen.has(entry.name)) throw new Error(`${label}: duplicate name '${entry.name}'`);
    seen.add(entry.name);
    if (!entry.description) throw new Error(`${label}: empty description for '${entry.name}'`);
  }
}

/**
 * Parse + validate all three docs pages into a {@link Catalog}. The same loud
 * failure modes as the codegen: a restructured or shrunken page throws and the
 * caller keeps the prior catalog (it NEVER replaces it with a malformed one).
 */
export function parseCatalog(pages: {
  tools: string;
  commands: string;
  subagents: string;
}): Catalog {
  const tools = parseToolsTable(pages.tools);
  const skills = parseBundledSkills(pages.commands);
  const subagents = parseBuiltinSubagents(pages.subagents);
  validateCatalog('tools', tools, CATALOG_FLOORS.tools);
  validateCatalog('skills', skills, CATALOG_FLOORS.skills);
  validateCatalog('subagents', subagents, CATALOG_FLOORS.subagents);
  return { tools, skills, subagents };
}
