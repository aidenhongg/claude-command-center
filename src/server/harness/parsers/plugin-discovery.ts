/**
 * Discover INSTALLED plugins, once per scan. The source of truth is the settings
 * stack's `enabledPlugins` (`"<plugin>@<marketplace>": true`), resolved through
 * `~/.claude/plugins/known_marketplaces.json` → `installLocation`. A marketplace
 * install location is a full catalog clone, so presence on disk ≠ installed —
 * only enabled entries become plugins. The legacy `~/.claude/plugins/cache/`
 * root (older Claude Code) is still walked as a fallback: anything there IS
 * installed. A plugin root is a directory containing
 * `.claude-plugin/plugin.json`; its components live in sibling `skills/`,
 * `commands/`, `agents/` dirs. Discovery is defensive (SPEC §12.3): an
 * unexpected layout yields fewer plugins, never an error — but every enabled
 * entry that cannot be resolved is LOGGED (`PLUGIN_UNRESOLVED`), and malformed
 * config shapes are logged (`TYPE_MISMATCH`/`INVALID_JSON`), not skipped
 * silently. Shared by the component parsers (plugin-scoped items) and the
 * `plugins` parser (manifest provenance).
 */
import { readdir } from 'node:fs/promises';
import { join, basename } from 'node:path';
import { FILES, PLUGIN_MANIFEST_DIR } from '../../../shared/paths-spec.js';
import type { Roots } from '../../../shared/types.js';
import { DiagnosticCode } from '../../diagnostics/diagnostic.js';
import type { Logger } from '../../diagnostics/logger.js';
import { knownMarketplacesFile, pluginCacheDir, settingsFiles } from '../paths.js';
import { asRecord } from './frontmatter.js';
import type { SafeReadFn } from './read.js';

export interface PluginInfo {
  name: string;
  dir: string;
  manifestPath: string;
  manifest: Record<string, unknown> | null;
  /** Resolving marketplace name; null for the legacy cache layout. */
  marketplace: string | null;
}

export async function discoverPlugins(
  roots: Roots,
  read: SafeReadFn,
  logger: Logger,
): Promise<PluginInfo[]> {
  const found = new Map<string, PluginInfo>(); // keyed by plugin dir

  // 1. enabledPlugins (settings stack) resolved via known_marketplaces.json.
  const enabled = await collectEnabledPlugins(roots, read, logger);
  if (enabled.size > 0) {
    const marketplaces = await readKnownMarketplaces(roots, read, logger);
    for (const [marketplace, names] of enabled) {
      const installLocation = marketplaces.get(marketplace);
      if (installLocation === undefined) {
        for (const name of names) {
          logger.warn(
            DiagnosticCode.PLUGIN_UNRESOLVED,
            `enabled plugin '${name}@${marketplace}' — marketplace not in known_marketplaces.json`,
            { path: knownMarketplacesFile(roots) },
          );
        }
        continue;
      }
      const inClone = await walkPluginRoots(installLocation, read, marketplace);
      const byName = new Map(inClone.map((p) => [p.name, p]));
      for (const name of names) {
        const plugin = byName.get(name);
        if (plugin) found.set(plugin.dir, plugin);
        else {
          logger.warn(
            DiagnosticCode.PLUGIN_UNRESOLVED,
            `enabled plugin '${name}@${marketplace}' not found under its marketplace install location`,
            { path: installLocation },
          );
        }
      }
    }
  }

  // 2. Legacy cache layout — anything present is installed.
  for (const plugin of await walkPluginRoots(pluginCacheDir(roots), read, null)) {
    if (!found.has(plugin.dir)) found.set(plugin.dir, plugin);
  }
  return [...found.values()];
}

/**
 * Union of `enabledPlugins` keys with value `true` across the whole settings
 * stack, grouped marketplace → plugin names. Which file wins per project only
 * matters for the deferred toggle UI (SPEC §14); for the inventory, enabled
 * anywhere = installed. Malformed shapes are logged, never silently dropped.
 */
async function collectEnabledPlugins(
  roots: Roots,
  read: SafeReadFn,
  logger: Logger,
): Promise<Map<string, string[]>> {
  const byMarketplace = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const file of settingsFiles(roots)) {
    const result = await read(file.path);
    if (!result.ok) continue; // a missing settings file is normal
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.text);
    } catch {
      continue; // the settings parser owns the parse-error flag for this file
    }
    const entries = asRecord(parsed)?.['enabledPlugins'];
    if (entries == null) continue;
    const record = asRecord(entries);
    if (!record) {
      logger.warn(DiagnosticCode.TYPE_MISMATCH, 'enabledPlugins is not an object', {
        path: file.path,
        detail: { expected: 'object', got: typeof entries },
      });
      continue;
    }
    for (const [key, value] of Object.entries(record)) {
      if (typeof value !== 'boolean') {
        logger.warn(DiagnosticCode.TYPE_MISMATCH, `enabledPlugins['${key}'] is not a boolean`, {
          path: file.path,
          detail: { expected: 'boolean', got: typeof value },
        });
        continue;
      }
      if (!value || seen.has(key)) continue;
      seen.add(key);
      const at = key.lastIndexOf('@');
      if (at <= 0 || at === key.length - 1) {
        logger.warn(
          DiagnosticCode.PLUGIN_UNRESOLVED,
          `enabledPlugins key '${key}' is not <plugin>@<marketplace>`,
          { path: file.path },
        );
        continue;
      }
      const marketplace = key.slice(at + 1);
      const list = byMarketplace.get(marketplace);
      if (list) list.push(key.slice(0, at));
      else byMarketplace.set(marketplace, [key.slice(0, at)]);
    }
  }
  return byMarketplace;
}

/** known_marketplaces.json → marketplace name → installLocation. Missing file is normal. */
async function readKnownMarketplaces(
  roots: Roots,
  read: SafeReadFn,
  logger: Logger,
): Promise<Map<string, string>> {
  const path = knownMarketplacesFile(roots);
  const map = new Map<string, string>();
  const result = await read(path);
  if (!result.ok) return map;
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.text);
  } catch {
    logger.warn(DiagnosticCode.INVALID_JSON, 'known_marketplaces.json is invalid JSON', { path });
    return map;
  }
  const record = asRecord(parsed);
  if (!record) {
    logger.warn(DiagnosticCode.TYPE_MISMATCH, 'known_marketplaces.json is not an object', {
      path,
      detail: { expected: 'object', got: typeof parsed },
    });
    return map;
  }
  for (const [name, entry] of Object.entries(record)) {
    const installLocation = asRecord(entry)?.['installLocation'];
    if (typeof installLocation === 'string') map.set(name, installLocation);
    else {
      logger.warn(
        DiagnosticCode.TYPE_MISMATCH,
        `marketplace '${name}' has no installLocation string`,
        { path, detail: { expected: 'string', got: typeof installLocation } },
      );
    }
  }
  return map;
}

/** All plugin roots (dirs with .claude-plugin/plugin.json) under `root`, recursively. */
async function walkPluginRoots(
  root: string,
  read: SafeReadFn,
  marketplace: string | null,
): Promise<PluginInfo[]> {
  const found: PluginInfo[] = [];
  await walk(root, 0);
  return found;

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > 5) return;
    const manifestPath = join(dir, PLUGIN_MANIFEST_DIR, FILES.pluginManifest);
    const result = await read(manifestPath);
    if (result.ok) {
      let manifest: Record<string, unknown> | null = null;
      try {
        manifest = asRecord(JSON.parse(result.text));
      } catch {
        /* invalid manifest — still record the plugin, name from dir */
      }
      const name =
        typeof manifest?.['name'] === 'string' ? (manifest['name'] as string) : basename(dir);
      found.push({ name, dir, manifestPath, manifest, marketplace });
      return; // a plugin root is a leaf — do not descend into its components
    }
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        await walk(join(dir, entry.name), depth + 1);
      }
    }
  }
}
