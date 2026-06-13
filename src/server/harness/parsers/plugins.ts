/**
 * Plugins: one item per installed plugin (provenance only, read-only). Plugin
 * components (skills/commands/agents) are surfaced by the component parsers as
 * plugin-authored items; this parser just records the manifest. A missing/invalid
 * manifest degrades to a parse-error item.
 */
import type { Flag, HarnessItem } from '../../../shared/types.js';
import { makeItem, parseErrorFlag, type Parser } from './types.js';

export const pluginsParser: Parser = {
  module: 'plugin',
  async scan(ctx) {
    const items: HarnessItem[] = [];
    for (const plugin of ctx.plugins) {
      const read = await ctx.safeReadText(plugin.manifestPath);
      const tokens = read.ok
        ? ctx.countTokens(read.text, { path: plugin.manifestPath, mtime: read.mtime })
        : null;
      const flags: Flag[] = plugin.manifest
        ? []
        : [parseErrorFlag('missing or invalid plugin.json')];
      const meta: Record<string, unknown> = {};
      if (plugin.manifest?.['version'] != null) meta['version'] = plugin.manifest['version'];
      if (plugin.manifest?.['description'] != null)
        meta['description'] = plugin.manifest['description'];
      if (plugin.marketplace != null) meta['marketplace'] = plugin.marketplace;
      items.push(
        makeItem({
          module: 'plugin',
          name: plugin.name,
          authorship: 'plugin',
          scope: null,
          projectPath: null,
          source: plugin.name,
          filePath: plugin.manifestPath,
          tokens,
          alwaysLoaded: false,
          meta,
          flags,
        }),
      );
    }
    return items;
  },
};
