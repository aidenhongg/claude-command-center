/**
 * The single source of the editability matrix (SPEC §8.4), keyed on authorship.
 * Used by parsers to set each item's `editable` + `editReason` for the UI. Write
 * requests are enforced independently by the path allowlist (`buildAllowRoots`
 * in `paths.ts`), which is derived from the same rules — the client `editable`
 * flag is advisory and never trusted on write.
 */
import type { Authorship, Module, ScopeTag } from '../../shared/types.js';

export interface Editability {
  editable: boolean;
  reason?: string;
}

export function itemEditability(
  module: Module,
  authorship: Authorship,
  scope: ScopeTag | null,
): Editability {
  if (authorship === 'organization')
    return { editable: false, reason: 'Managed/enterprise file — org policy, not user-owned.' };
  if (authorship === 'anthropic')
    return { editable: false, reason: 'Built into Claude Code — read-only.' };
  if (authorship === 'plugin')
    return { editable: false, reason: 'Owned by the plugin — edit upstream.' };
  // Personal/local MCP lives in ~/.claude.json alongside OAuth tokens; a bad edit
  // logs you out, so it is display-only (SPEC §8.4).
  if (module === 'mcp' && (scope === 'personal' || scope === 'local'))
    return { editable: false, reason: 'Lives in ~/.claude.json (OAuth/app state) — display only.' };
  return { editable: true };
}
