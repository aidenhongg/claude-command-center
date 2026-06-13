/**
 * The parser contract + item-construction helpers. Every parser enumerates
 * candidate files, reads via `ctx.safeReadText` (never throws), parses, and
 * returns `HarnessItem[]`. On parse failure it emits a `parse-error` item (raw
 * file still openable) and logs a diagnostic — it does not throw (§8.2).
 */
import { basename, extname } from 'node:path';
import type {
  Authorship,
  CountText,
  Flag,
  HarnessItem,
  Module,
  Roots,
  ScopeTag,
} from '../../../shared/types.js';
import type { Logger } from '../../diagnostics/logger.js';
import type { ReadResult, SafeReadFn } from './read.js';
import type { ScopedDir } from '../paths.js';
import type { PluginInfo } from './plugin-discovery.js';
import { itemEditability } from '../editability.js';

export type { CountText };

export interface ParseContext {
  roots: Roots;
  logger: Logger;
  countTokens: CountText;
  safeReadText: SafeReadFn;
  /** Plugin roots (authorship `plugin`) for component parsers — discovered once. */
  pluginRoots: ScopedDir[];
  /** Installed plugins for the `plugins` parser. */
  plugins: PluginInfo[];
}

export interface Parser {
  module: Module;
  scan(ctx: ParseContext): Promise<HarnessItem[]>;
}

export type { ReadResult };

/** Absolute paths already disambiguate placement, so ids need no scope segment. */
export function buildId(module: Module, absPath: string | null, subkey?: string): string {
  return `${module}:${absPath ?? 'builtin'}#${subkey ?? ''}`;
}

/** Display name derived from a file path (basename without extension). */
export function fileBaseName(p: string): string {
  return basename(p, extname(p));
}

export function parseErrorFlag(message: string): Flag {
  return { kind: 'parse-error', severity: 'warn', message };
}

export interface MakeItemArgs {
  module: Module;
  name: string;
  authorship: Authorship;
  scope: ScopeTag | null;
  projectPath: string | null;
  source: string;
  filePath: string | null;
  tokens: number | null;
  alwaysLoaded: boolean;
  meta: Record<string, unknown>;
  flags?: Flag[];
  descriptionTokens?: number;
  bodyTokens?: number;
  /** Inactive-in-every-session reason (HarnessItem.inactive). */
  inactive?: string;
  subkey?: string;
}

/** Construct a normalized item, applying the editability matrix centrally. */
export function makeItem(args: MakeItemArgs): HarnessItem {
  const { editable, reason } = itemEditability(args.module, args.authorship, args.scope);
  return {
    id: buildId(args.module, args.filePath, args.subkey),
    module: args.module,
    name: args.name,
    authorship: args.authorship,
    scope: args.scope,
    projectPath: args.projectPath,
    source: args.source,
    filePath: args.filePath,
    editable,
    tokens: args.tokens,
    alwaysLoaded: args.alwaysLoaded,
    meta: args.meta,
    flags: args.flags ?? [],
    ...(reason !== undefined ? { editReason: reason } : {}),
    ...(args.descriptionTokens !== undefined ? { descriptionTokens: args.descriptionTokens } : {}),
    ...(args.bodyTokens !== undefined ? { bodyTokens: args.bodyTokens } : {}),
    ...(args.inactive !== undefined ? { inactive: args.inactive } : {}),
  };
}
