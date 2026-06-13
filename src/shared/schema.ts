/**
 * Zod schemas are the single source of truth for the data model and API contract.
 * TS types are co-located via `z.infer` and re-exported from `types.ts`, so
 * validation and types never drift (IMPLEMENT §6). Validation runs at every
 * untrusted boundary: API requests (server), API responses (web), parsed config
 * fragments (parsers). The scan output itself is built from typed code and is not
 * re-validated server-side.
 */
import { z } from 'zod';
import {
  AUTHORSHIPS,
  SCOPE_TAGS,
  CREATE_SCOPES,
  MODULES,
  FLAG_KINDS,
  SEVERITIES,
} from './constants.js';

export const AuthorshipSchema = z.enum(AUTHORSHIPS);
export type Authorship = z.infer<typeof AuthorshipSchema>;

export const ScopeTagSchema = z.enum(SCOPE_TAGS);
export type ScopeTag = z.infer<typeof ScopeTagSchema>;

export const CreateScopeSchema = z.enum(CREATE_SCOPES);
export type CreateScope = z.infer<typeof CreateScopeSchema>;

export const ModuleSchema = z.enum(MODULES);
export type Module = z.infer<typeof ModuleSchema>;

export const FlagKindSchema = z.enum(FLAG_KINDS);
export type FlagKind = z.infer<typeof FlagKindSchema>;

export const SeveritySchema = z.enum(SEVERITIES);
export type Severity = z.infer<typeof SeveritySchema>;

export const FlagSchema = z.object({
  kind: FlagKindSchema,
  severity: SeveritySchema,
  message: z.string(),
});
export type Flag = z.infer<typeof FlagSchema>;

/** Another definition of the same (module, name) loadable in the same session. */
export const CollisionRefSchema = z.object({
  scope: ScopeTagSchema.nullable(),
  projectPath: z.string().nullable(),
});
export type CollisionRef = z.infer<typeof CollisionRefSchema>;

/**
 * Why an item is disabled in a given project. `local-toggle` = a CommandHub-managed
 * entry in that project's settings.local.json (the toggle can undo it);
 * `other-config` = any other settings file (`source` names it; toggle is locked).
 */
export const DisabledEntrySchema = z.object({
  kind: z.enum(['local-toggle', 'other-config']),
  source: z.string().optional(),
});
export type DisabledEntry = z.infer<typeof DisabledEntrySchema>;

export const HarnessItemSchema = z.object({
  id: z.string(),
  module: ModuleSchema,
  name: z.string(),
  /** WHO owns/ships it; read-only enforcement is keyed on this. */
  authorship: AuthorshipSchema,
  /** WHERE it lives (user-owned items); null = no scope badge. */
  scope: ScopeTagSchema.nullable(),
  /** WHICH project it is bound to (scope project/local and project state); else null. */
  projectPath: z.string().nullable(),
  source: z.string(),
  filePath: z.string().nullable(),
  editable: z.boolean(),
  editReason: z.string().optional(),
  tokens: z.number().nullable(),
  descriptionTokens: z.number().optional(),
  bodyTokens: z.number().optional(),
  alwaysLoaded: z.boolean(),
  meta: z.record(z.unknown()),
  flags: z.array(FlagSchema),
  /** Per-project disabled state (absent key = enabled in that project). */
  disabled: z.record(DisabledEntrySchema).optional(),
  /**
   * Present ⇒ inactive in EVERY session, for the stated human-readable reason
   * (e.g. an undescribed subagent). Independent of `disabled`, which is
   * per-project and toggle-driven; grey = inactive for any reason, the row
   * text says which.
   */
  inactive: z.string().optional(),
  collisions: z.array(CollisionRefSchema).optional(),
});
export type HarnessItem = z.infer<typeof HarnessItemSchema>;

export const ContributorSchema = z.object({
  label: z.string(),
  module: ModuleSchema,
  scope: ScopeTagSchema.nullable(),
  tokens: z.number(),
});
export type Contributor = z.infer<typeof ContributorSchema>;

export const ContextBudgetSchema = z.object({
  total: z.number(),
  thresholds: z.object({ recommended: z.number(), warning: z.number() }),
  contributors: z.array(ContributorSchema),
});
export type ContextBudget = z.infer<typeof ContextBudgetSchema>;

export const DiagnosticSchema = z.object({
  code: z.string(),
  severity: z.enum(['info', 'warn', 'error']),
  message: z.string(),
  path: z.string().optional(),
  detail: z.record(z.unknown()).optional(),
  at: z.string(),
});
export type Diagnostic = z.infer<typeof DiagnosticSchema>;

/** The settings.json / settings.local.json pair behind a tab's ⚙/✓ header buttons. */
export const SettingsFilePairSchema = z.object({
  settings: z.string(),
  settingsLocal: z.string(),
});
export type SettingsFilePair = z.infer<typeof SettingsFilePairSchema>;

export const ProjectRefSchema = z.object({
  path: z.string(),
  name: z.string(),
  isCurrent: z.boolean(),
  settingsFiles: SettingsFilePairSchema,
  /**
   * True for the home-as-project tab (SPEC §4.1): only project-bound STATE
   * (memory, generated workflows) is bound to it — its config root is the
   * personal scope, so component creates and per-project toggles don't apply.
   */
  stateOnly: z.boolean().optional(),
});
export type ProjectRef = z.infer<typeof ProjectRefSchema>;

/** One scan covers the whole world (personal + every known project). */
export const HarnessScanSchema = z.object({
  projects: z.array(ProjectRefSchema),
  items: z.array(HarnessItemSchema),
  personalSettingsFiles: SettingsFilePairSchema,
  generatedAt: z.string(),
  diagnostics: z.array(DiagnosticSchema),
});
export type HarnessScan = z.infer<typeof HarnessScanSchema>;

export const FileDTOSchema = z.object({
  path: z.string(),
  content: z.string(),
  mtime: z.number(),
  editable: z.boolean(),
  reason: z.string().optional(),
  tokens: z.number().nullable(),
  /** True when the path is allowlisted but absent on disk — Save will create it. */
  missing: z.boolean().optional(),
});
export type FileDTO = z.infer<typeof FileDTOSchema>;

/** Internal result of a write attempt; the route maps it to an HTTP status. */
export const WriteResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), mtime: z.number(), tokens: z.number().nullable() }),
  z.object({
    ok: z.literal(false),
    reason: z.enum(['stale', 'invalid', 'not-allowed', 'io-error']),
    message: z.string(),
    detail: z.unknown().optional(),
  }),
]);
export type WriteResult = z.infer<typeof WriteResultSchema>;

/** Wire body returned by a successful `PUT /api/file`. */
export const WriteOkResponseSchema = z.object({ mtime: z.number(), tokens: z.number().nullable() });
export type WriteOkResponse = z.infer<typeof WriteOkResponseSchema>;

export const ErrorEnvelopeSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
});
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

// ---------------------------------------------------------------------------
// API request schemas (validated by server middleware) + small response shapes
// ---------------------------------------------------------------------------

export const FileQuerySchema = z.object({ path: z.string().min(1) });
export type FileQuery = z.infer<typeof FileQuerySchema>;

export const FilePutSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
  expectedMtime: z.number(),
  allowInvalid: z.boolean().optional(),
});
export type FilePut = z.infer<typeof FilePutSchema>;

export const RevertBodySchema = z.object({ path: z.string().min(1) });
export type RevertBody = z.infer<typeof RevertBodySchema>;

/** `POST /api/reveal` — open the OS file manager at a path (read-allowlisted). */
export const RevealSchema = z.object({ path: z.string().min(1) });
export type Reveal = z.infer<typeof RevealSchema>;

export const TokensBodySchema = z.object({ text: z.string() });
export type TokensBody = z.infer<typeof TokensBodySchema>;

export const TokensResultSchema = z.object({ tokens: z.number() });
export type TokensResult = z.infer<typeof TokensResultSchema>;

/** `POST /api/items` — the server computes the path; the web never builds file content. */
export const ItemCreateSchema = z.object({
  module: ModuleSchema,
  target: z.object({
    // CreateScope, not ScopeTag: an `ancestor` target is rejected (logged 422)
    // at the validation boundary instead of being mis-routed by the templates.
    scope: CreateScopeSchema,
    projectPath: z.string().optional(),
  }),
  name: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'name must be a slug (letters, digits, . _ -)'),
});
export type ItemCreate = z.infer<typeof ItemCreateSchema>;

export const ItemCreateResultSchema = z.object({ path: z.string() });
export type ItemCreateResult = z.infer<typeof ItemCreateResultSchema>;

/** `POST /api/toggle` — apply/remove a Claude Code disable mechanism for one project. */
export const ToggleBodySchema = z.object({
  module: ModuleSchema,
  name: z.string().min(1),
  projectPath: z.string().min(1),
  disabled: z.boolean(),
});
export type ToggleBody = z.infer<typeof ToggleBodySchema>;

/**
 * `DELETE /api/projects` — forget projects from Claude Code's known-projects
 * list (the `projects` keys of ~/.claude.json). Files on disk are not touched.
 */
export const ProjectsDeleteSchema = z.object({
  paths: z.array(z.string().min(1)).min(1),
});
export type ProjectsDelete = z.infer<typeof ProjectsDeleteSchema>;

export const ProjectsDeleteResultSchema = z.object({
  ok: z.literal(true),
  removed: z.array(z.string()),
});
export type ProjectsDeleteResult = z.infer<typeof ProjectsDeleteResultSchema>;

export const OkResultSchema = z.object({ ok: z.literal(true) });

export const DiagnosticsResultSchema = z.array(DiagnosticSchema);
