/**
 * Scan orchestration (§8.1). Pure given its inputs and deterministic — time is
 * injected by the route as `generatedAt`, not here. One scan covers personal +
 * every known project; views are pure client-side filters. Each parser runs
 * degrade-safe: an unexpected throw is logged (PARSER_CRASH) and skipped so the
 * rest of the scan still renders (constraint #2). Diagnostics emitted during the
 * scan are collected for the response (and remain in the global ring buffer).
 */
import { basename, join } from 'node:path';
import type {
  Diagnostic,
  HarnessItem,
  HarnessScan,
  ProjectRef,
  Roots,
} from '../../shared/types.js';
import { STATE, encodeProjectStateDir } from '../../shared/paths-spec.js';
import type { Logger } from '../diagnostics/logger.js';
import { DiagnosticCode } from '../diagnostics/diagnostic.js';
import { safeReadText as defaultRead, type SafeReadFn } from './parsers/read.js';
import { listChildDirs } from './parsers/read.js';
import type { CountText, ParseContext } from './parsers/types.js';
import { PARSERS } from './parsers/index.js';
import { discoverPlugins } from './parsers/plugin-discovery.js';
import { stateProjects, tabSettingsFiles } from './paths.js';
import { tagCollisions } from './passes/collisions.js';
import { computeDisabled } from './passes/disabled.js';
import { flagOverBudget } from './passes/tokens.js';
import { applyFlags } from './passes/flags.js';
import { redactMeta } from './passes/redact.js';

export type ScanResult = Omit<HarnessScan, 'generatedAt'>;

export interface ScanInput {
  roots: Roots;
  logger: Logger;
  countTokens: CountText;
  safeReadText?: SafeReadFn;
}

/**
 * Build-time verification of the state-dir encoding (IMPLEMENT.md §17): any
 * project that has been used has a `~/.claude/projects/<encoded>` dir
 * (transcripts live there), so known projects with state dirs present but ZERO
 * encoding matches means the encoding rule is wrong — warn, degrade, never crash.
 */
async function verifyStateDirEncoding(roots: Roots, logger: Logger): Promise<void> {
  const known = stateProjects(roots);
  if (known.length === 0) return;
  const stateRoot = join(roots.personal, STATE.projects);
  const dirs = await listChildDirs(stateRoot);
  if (dirs.length === 0) return; // no per-project state at all — nothing to verify
  const names = new Set(dirs.map((d) => basename(d)));
  if (!known.some((p) => names.has(encodeProjectStateDir(p)))) {
    logger.warn(
      DiagnosticCode.ENCODE_MISMATCH,
      'no known project matches a state dir under ~/.claude/projects — memory/workflow state may be missing',
      { path: stateRoot },
    );
  }
}

export async function scan(input: ScanInput): Promise<ScanResult> {
  const safeReadText = input.safeReadText ?? defaultRead;
  const collected: Diagnostic[] = [];

  // Wrap the logger so scan-time diagnostics are also collected into the response.
  const logger: Logger = {
    ...input.logger,
    info: (code, message, opts) => {
      const d = input.logger.info(code, message, opts);
      collected.push(d);
      return d;
    },
    warn: (code, message, opts) => {
      const d = input.logger.warn(code, message, opts);
      collected.push(d);
      return d;
    },
    error: (code, message, opts) => {
      const d = input.logger.error(code, message, opts);
      collected.push(d);
      return d;
    },
  };

  await verifyStateDirEncoding(input.roots, logger);

  const plugins = await discoverPlugins(input.roots, safeReadText, logger);
  const pluginRoots = plugins.map((p) => ({
    authorship: 'plugin' as const,
    scope: null,
    projectPath: null,
    source: p.name,
    dir: p.dir,
  }));

  const ctx: ParseContext = {
    roots: input.roots,
    logger,
    countTokens: input.countTokens,
    safeReadText,
    pluginRoots,
    plugins,
  };

  const results = await Promise.all(
    PARSERS.map(async (parser) => {
      try {
        return await parser.scan(ctx);
      } catch (e) {
        logger.error(
          DiagnosticCode.PARSER_CRASH,
          `parser '${parser.module}' crashed: ${(e as Error).message}`,
        );
        return [] as HarnessItem[];
      }
    }),
  );
  const items = results.flat();

  // Home-as-project (§4.1) participates wherever per-project STATE matters:
  // its items join the same-session collision/disabled model and it gets a tab,
  // marked stateOnly (its config root IS the personal scope). Its settings pair
  // is <home>/.claude/settings*.json — factually the files a home-cwd session
  // reads at project level (they coincide with the personal pair).
  const known = stateProjects(input.roots);
  tagCollisions(items, known);
  computeDisabled(items, known);
  flagOverBudget(items);
  applyFlags(items);
  redactMeta(items);

  const current = input.roots.currentProject?.toLowerCase() ?? null;
  const projects: ProjectRef[] = [...known]
    .sort((a, b) => a.localeCompare(b))
    .map((p) => ({
      path: p,
      name: basename(p),
      isCurrent: p.toLowerCase() === current,
      settingsFiles: tabSettingsFiles(input.roots, p),
      ...(p === input.roots.homeProject ? { stateOnly: true } : {}),
    }));

  return {
    projects,
    items,
    personalSettingsFiles: tabSettingsFiles(input.roots),
    diagnostics: collected,
  };
}
