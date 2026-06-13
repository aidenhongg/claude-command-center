/** Pure display helpers + label maps. */
import type { Authorship, Module, ProjectRef, ScopeTag } from '../../shared/types.js';
import { PROJECT_PASTEL_COUNT } from '../../shared/constants.js';

export function formatTokens(n: number | null | undefined): string {
  if (n == null) return '—';
  if (n < 1000) return `≈${n}`;
  return `≈${(n / 1000).toFixed(1)}k`;
}

export function shortPath(p: string): string {
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts.length <= 3 ? p : '…/' + parts.slice(-3).join('/');
}

/** Tab section display order — also the GUI visibility list ('setting' is data-only). */
export const SECTION_ORDER: readonly Module[] = [
  'context',
  'skill',
  'command',
  'workflow',
  'subagent',
  'hook',
  'mcp',
  'memory',
  'plugin',
  'tool',
];
export const VISIBLE_MODULES: ReadonlySet<Module> = new Set(SECTION_ORDER);

/**
 * Compile-time guard (SPEC decision 21 — `SECTION_ORDER` is the single
 * GUI-visibility source): every module except the data-only `setting` (§3) must
 * be listed above. Adding a module to the shared `MODULES` enum without placing
 * it here makes this assignment fail to compile, instead of the new module
 * silently never rendering in any tab. (Tuple-wrapped to defeat distribution.)
 */
type _AllVisibleListed = [Exclude<Module, 'setting'>] extends [(typeof SECTION_ORDER)[number]]
  ? true
  : never;
const _allVisibleListed: _AllVisibleListed = true;
void _allVisibleListed;

/** The sidebar Types filter — exactly these seven, always rendered, in this order. */
export const TYPE_FILTER_ORDER: readonly Module[] = [
  'skill',
  'memory',
  'workflow',
  'tool',
  'command',
  'subagent',
  'context',
];

export const MODULE_LABELS: Record<Module, string> = {
  skill: 'Skills',
  command: 'Commands',
  workflow: 'Workflows',
  subagent: 'Subagents',
  hook: 'Hooks',
  mcp: 'MCP Servers',
  context: 'Context',
  memory: 'Memory',
  plugin: 'Plugins',
  setting: 'Settings',
  tool: 'Harness Tools',
};

export const MODULE_ICONS: Record<Module, string> = {
  skill: '◆',
  command: '/',
  workflow: '⛓',
  subagent: '◈',
  hook: '⎇',
  mcp: '⧉',
  context: '❏',
  memory: '✦',
  plugin: '⊞',
  setting: '⚙',
  tool: '⚒',
};

export const SCOPE_LABELS: Record<ScopeTag, string> = {
  personal: 'Personal',
  project: 'Project',
  local: 'Local',
  ancestor: 'Ancestor',
};

export const AUTHORSHIP_LABELS: Record<Authorship, string> = {
  user: 'User',
  organization: 'Organization',
  plugin: 'Plugin',
  anthropic: 'Anthropic',
};

export const FLAG_ICONS: Record<string, string> = {
  'name-collision': '⧉',
  security: '🔒',
  'over-budget': '▣',
  'parse-error': '⊘',
  'broken-ref': '⚠',
};

/**
 * The one pastel-assignment function: project i (in the scan's sorted project
 * list) uses pastel i mod N — reused for its tab header, project chips, and the
 * view dropdown.
 */
export function projectColor(path: string, projects: ProjectRef[]): string {
  const index = Math.max(
    0,
    projects.findIndex((p) => p.path === path),
  );
  return `var(--project-pastel-${index % PROJECT_PASTEL_COUNT})`;
}

export function projectName(path: string, projects: ProjectRef[]): string {
  return projects.find((p) => p.path === path)?.name ?? path.split(/[\\/]/).pop() ?? path;
}
