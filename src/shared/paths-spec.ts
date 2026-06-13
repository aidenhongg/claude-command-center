/**
 * Pure, fs-free path templates: WHERE each module's files live, as relative
 * segments and per-OS candidates. `harness/paths.ts` joins these with the
 * resolved roots to produce absolute paths. No Node APIs here so the module is
 * safe to typecheck under the web (DOM) tsconfig too.
 */

/** Subdirectories under a `.claude`-style config root (personal or project). */
export const DIRS = {
  skills: 'skills',
  commands: 'commands',
  workflows: 'workflows',
  agents: 'agents',
  rules: 'rules',
  plugins: 'plugins',
} as const;

/** Well-known file names. */
export const FILES = {
  skill: 'SKILL.md',
  /** Auto-memory index — always-loaded (parser flags it; template creates it). */
  memoryIndex: 'MEMORY.md',
  claudeMd: 'CLAUDE.md',
  claudeLocalMd: 'CLAUDE.local.md',
  settings: 'settings.json',
  settingsLocal: 'settings.local.json',
  managedSettings: 'managed-settings.json',
  mcp: '.mcp.json',
  pluginManifest: 'plugin.json',
} as const;

/** LEGACY plugin install root: ~/.claude/plugins/cache (older Claude Code). */
export const PLUGIN_CACHE = 'cache';
/**
 * Marketplace registry: ~/.claude/plugins/known_marketplaces.json maps each
 * marketplace name to its `installLocation` (a full catalog clone — presence in
 * the clone does NOT mean installed; only `enabledPlugins` entries are).
 */
export const KNOWN_MARKETPLACES = 'known_marketplaces.json';
/** Marker dir holding a plugin's manifest: <plugin>/.claude-plugin/plugin.json. */
export const PLUGIN_MANIFEST_DIR = '.claude-plugin';

/** App state file holding OAuth + personal/local MCP (read-only; SPEC §4). */
export const CLAUDE_JSON = '.claude.json';

/**
 * Per-project state under ~/.claude/projects/<encoded>: auto-memory and
 * Workflow-tool run scripts (plus transcripts, which we never scan). The
 * remaining names are personal-root subtrees/files a live session rewrites
 * constantly but which carry no config — the watcher ignores them (ERRORS B4).
 */
export const STATE = {
  projects: 'projects',
  memory: 'memory',
  workflows: 'workflows',
  todos: 'todos',
  fileHistory: 'file-history',
  sessionEnv: 'session-env',
  shellSnapshots: 'shell-snapshots',
  pasteCache: 'paste-cache',
  history: 'history.jsonl',
} as const;

/**
 * Encode a project path into its state-dir name: every non-alphanumeric char
 * becomes `-` (verified against real ~/.claude/projects dirs). We only ever
 * ENCODE known project paths — never decode (the mapping is lossy).
 */
export function encodeProjectStateDir(projectPath: string): string {
  return projectPath.replace(/[^A-Za-z0-9]/g, '-');
}

/** The user's personal config dir name and the app's own state dir name. */
export const PERSONAL_DIR = '.claude';
export const APP_DIR = '.commandhub';

/**
 * Managed-settings directory candidates per platform (SPEC §4). First existing
 * wins; if none exist there are simply no managed items (never an error).
 * `platform` is `process.platform` passed as a string to avoid a Node type dep.
 */
export function managedDirCandidates(platform: string): string[] {
  if (platform === 'win32') return ['C:\\Program Files\\ClaudeCode'];
  if (platform === 'darwin') return ['/Library/Application Support/ClaudeCode', '/etc/claude-code'];
  return ['/etc/claude-code'];
}
