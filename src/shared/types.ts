/**
 * The shared type surface. All types are derived from the Zod schemas in
 * `schema.ts` via `z.infer` (single source of truth) and simply re-exported here
 * so both server and web import data-model types from one stable module.
 */
export type {
  Authorship,
  ScopeTag,
  CreateScope,
  Module,
  FlagKind,
  Severity,
  Flag,
  CollisionRef,
  DisabledEntry,
  HarnessItem,
  Contributor,
  ContextBudget,
  Diagnostic,
  HarnessScan,
  FileDTO,
  WriteResult,
  WriteOkResponse,
  ErrorEnvelope,
  ProjectRef,
  SettingsFilePair,
  FileQuery,
  FilePut,
  RevertBody,
  TokensBody,
  TokensResult,
  ItemCreate,
  ItemCreateResult,
  ToggleBody,
  ProjectsDelete,
  ProjectsDeleteResult,
} from './schema.js';

/**
 * Resolved filesystem roots. The *type* lives in shared so `security/allowlist`
 * can depend on it without importing `harness` (preserving the §15 acyclic
 * graph); the *resolver* `resolveRoots()` lives in `harness/roots.ts`.
 */
export interface Roots {
  /** ~/.claude — the user's personal config dir (may not exist on disk). */
  personal: string;
  /** Every known project root (existing on disk), sorted, deduped. */
  projects: string[];
  /**
   * The home dir when it is itself a known project (a ~/.claude.json key, the
   * cwd, or --project). Its CONFIG tree is never scanned as a project — that
   * would re-emit every personal item — but its per-project STATE
   * (memory, generated workflows) is scanned and shown as a state-only
   * project tab (SPEC §4.1). Null otherwise.
   */
  homeProject: string | null;
  /** The cwd-with-marker or `--project` project, or null. Member of `projects` (or equal to `homeProject`). */
  currentProject: string | null;
  /** ~/.claude.json — app state / personal + local MCP / OAuth (read-only). */
  claudeJson: string;
  /** Managed-settings directory, or null when none was found. */
  managed: string | null;
  /** ~/.commandhub — the app's own state (backups, logs); never inside ~/.claude. */
  appHome: string;
}

/** Token counter; caching by (path, mtime) is layered on in `server/context.ts`. */
export type CountText = (text: string, key?: { path: string; mtime: number }) => number;

/** Path allowlist derived from {@link Roots} (built in `harness/paths.ts`). */
export interface AllowRoots {
  /** Roots (dirs or specific files) the API may read from. */
  read: string[];
  /** Roots the API may write to. */
  write: string[];
  /** Subtrees inside write roots that remain read-only (e.g. the plugin cache). */
  readonly: string[];
}
