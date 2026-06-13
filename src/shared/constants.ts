/**
 * Static, dependency-free constants shared across server and web.
 * The canonical literal unions (authorships, scope tags, modules, flags) live
 * here as `as const` tuples; Zod enums and TS types are derived from them in
 * `schema.ts`.
 */

/** WHO owns/ships an item. Read-only enforcement is keyed on this. */
export const AUTHORSHIPS = ['user', 'organization', 'plugin', 'anthropic'] as const;

/**
 * WHERE a user-owned item lives. `null` on an item = no scope badge.
 * `ancestor` = a CLAUDE.md in a parent directory of a project — real Claude Code
 * walks the cwd's parents up to the filesystem root, so it loads with that
 * project's sessions without belonging to the project.
 */
export const SCOPE_TAGS = ['personal', 'project', 'local', 'ancestor'] as const;

/** Scopes `POST /api/items` may target — ancestor items are found, never created. */
export const CREATE_SCOPES = ['personal', 'project', 'local'] as const;

/**
 * Provenance label (`HarnessItem.source`, SPEC §6) for the built-in `anthropic`
 * inventory (tools, bundled skills, built-in subagents). One definition so the
 * tools/skills/subagents parsers can't drift to typo-split labels.
 */
export const CLAUDE_CODE_SOURCE = 'claude-code';

/**
 * Session-token transport names (SPEC §11.3), shared so the server gate
 * (`middleware/auth.ts`), the opened URL (`instance.ts`), and the web client
 * (`web/api.ts`) can never disagree — a header-name typo would silently disable
 * the CSRF check while still returning 200. EventSource can't set headers, so
 * SSE authenticates via the query key.
 */
export const SESSION_TOKEN_HEADER = 'X-CommandHub-Token';
export const SESSION_TOKEN_QUERY = 't';

export const MODULES = [
  'skill',
  'command',
  'workflow',
  'subagent',
  'hook',
  'mcp',
  'context',
  'memory',
  'plugin',
  'setting',
  'tool',
] as const;

export const FLAG_KINDS = [
  'name-collision',
  'security',
  'over-budget',
  'parse-error',
  'broken-ref',
] as const;

export const SEVERITIES = ['info', 'warn', 'danger'] as const;

type Severity = (typeof SEVERITIES)[number];

/**
 * Per-project disable mechanisms that exist in Claude Code itself (verified
 * against official docs). Only modules listed here render a toggle — "disabled"
 * must mean Claude Code actually skips it, never a dashboard-only fiction.
 * All mechanisms are applied by editing `<P>/.claude/settings.local.json`.
 */
export const DISABLE_MECHANISMS = {
  /** `skillOverrides: { "<name>": "off" }` (skills and commands share the namespace). */
  skill: 'skill-override',
  command: 'skill-override',
  /** `permissions.deny: ["Agent(<name>)"]`. */
  subagent: 'agent-deny',
  /** `permissions.deny: ["<ToolName>"]` (bare, unscoped). */
  tool: 'tool-deny',
  /** `disabledMcpjsonServers: ["<name>"]`. */
  mcp: 'mcp-disabled',
} as const;

export type DisableMechanism = (typeof DISABLE_MECHANISMS)[keyof typeof DISABLE_MECHANISMS];

/** Modules `POST /api/items` can create from a template (others → 422 NO_CREATE). */
export const CREATABLE_MODULES = [
  'skill',
  'command',
  'workflow',
  'subagent',
  'context',
  'memory',
] as const;

/** Number of `--project-pastel-N` theme tokens; project i (sorted) uses i mod N. */
export const PROJECT_PASTEL_COUNT = 8;

/** Startup context-budget thresholds (approximate tokens). Advisory only (SPEC §7.2). */
export const BUDGET_THRESHOLDS = { recommended: 500, warning: 2000 } as const;

/** An always-loaded item contributing more than this many tokens is flagged `over-budget`. */
export const OVER_BUDGET_ITEM_TOKENS = 1000;

/** Coarse, explicitly-labeled per-MCP-server name overhead at session start (SPEC §7.2). */
export const MCP_NAME_OVERHEAD_TOKENS = 8;

/** Backups retained per file under ~/.commandhub/backups (SPEC §8.3). */
export const BACKUP_RETENTION = 20;

/**
 * Hard cap on an inbound `/api` request body (defense-in-depth, the ingress
 * mirror of the outbound docs-fetch cap). Every body is token-gated (SPEC §11.3)
 * so this is not an outsider vector — it bounds a pathological local body before
 * it is buffered + tokenized. Config files are KB-scale; 10 MB is far beyond any
 * real CLAUDE.md / settings / skill.
 */
export const MAX_REQUEST_BYTES = 10_000_000;

/** Mask rendered in place of a detected secret value in list views (SPEC §11.4). */
export const SECRET_MASK = 'sk-ant-•••••';

/**
 * Secret detection (security/mask.ts). A value is masked when its KEY matches
 * `SECRET_KEY_PATTERN` or its VALUE matches one of `SECRET_VALUE_PATTERNS`. The
 * distinctive token shapes are matched ANYWHERE in the value (a secret embedded
 * in a hook/MCP command, header, or URL string must still mask — not only when
 * it is the whole value); the broad hex/base64 catch-alls stay whole-value
 * anchored, or they would mask ordinary hash-/path-looking substrings.
 */
export const SECRET_KEY_PATTERN =
  /(^authorization$|^api[_-]?key$|^password$|^secret$|^client[_-]?secret$|_token$|_key$|_secret$|access[_-]?token)/i;

export const SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  // `\b` anchors each token to a word boundary: it still matches a secret embedded
  // after a space/quote/colon (`Bearer sk-…`, `token=ghp_…`) but NOT one buried
  // mid-word (`ask-the-user-…` must not mask), avoiding false positives.
  /\bsk-[a-z]+-[A-Za-z0-9_-]{12,}/i, // sk-ant-…, sk-…
  /\bgh[pousr]_[A-Za-z0-9]{20,}/, // GitHub tokens
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/, // Slack tokens
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./, // JWT
  /^[A-Fa-f0-9]{40,}$/, // long hex (whole value)
  /^[A-Za-z0-9+/]{48,}={0,2}$/, // long base64 (whole value)
];

/**
 * Security heuristics for scanning command strings (hooks, workflows, commands).
 * Table-driven for interpretability (SPEC §9.4) — visibility, not a guarantee.
 * MCP-specific checks (autoApprove, remote URL) live in `passes/flags.ts`.
 */
export interface SecurityHeuristic {
  id: string;
  pattern: RegExp;
  severity: Severity;
  message: string;
}

export const SECURITY_HEURISTICS: readonly SecurityHeuristic[] = [
  {
    id: 'pipe-to-shell',
    pattern: /\|\s*(sh|bash|zsh|iex|Invoke-Expression)\b/i,
    severity: 'danger',
    message: 'pipes content to a shell interpreter',
  },
  {
    id: 'network-call',
    pattern: /\b(curl|wget|nc|ncat|telnet|Invoke-WebRequest|Invoke-RestMethod|iwr)\b/i,
    severity: 'warn',
    message: 'makes a network call',
  },
  {
    id: 'credential-path',
    pattern: /(\.ssh\b|\.aws\b|\.gnupg\b|id_rsa|\.netrc|credentials\.json|\.pem\b)/i,
    severity: 'warn',
    message: 'references a credential path',
  },
  {
    id: 'background-exec',
    pattern: /(\bStart-Process\b|&\s*$)/m,
    severity: 'info',
    message: 'runs a process in the background',
  },
];
