/**
 * Startup context budget (SPEC §7.2): sum only the always-loaded contributions —
 * every CLAUDE.md level (+ resolved @imports), unconditional rules, MEMORY.md,
 * skill and command descriptions, and a coarse per-MCP-server name overhead. A
 * rough estimate; it does not resolve same-name collisions (consistent with SPEC §5).
 *
 * Pure arithmetic over already-tokenized items. A session never loads two
 * projects, so the budget is computed PER VIEW by the web over that view's
 * items (personal view: personal + local; project view: personal + that
 * project; global view: none — an all-projects sum is a fiction).
 */
import type { ContextBudget, Contributor, HarnessItem, ScopeTag } from './types.js';
import { BUDGET_THRESHOLDS, MCP_NAME_OVERHEAD_TOKENS } from './constants.js';

/**
 * The portion of an item that counts toward the startup budget. An item carrying
 * the `descriptionTokens`/`bodyTokens` split (skills, commands — SPEC §7.1)
 * contributes only its description; otherwise the whole file is always-loaded.
 */
export function startupContribution(item: HarnessItem): number {
  if (!item.alwaysLoaded) return 0;
  const own = item.descriptionTokens ?? item.tokens ?? 0;
  const imported =
    typeof item.meta['importedTokens'] === 'number' ? (item.meta['importedTokens'] as number) : 0;
  return own + imported;
}

export function buildBudget(items: HarnessItem[]): ContextBudget {
  const contributors: Contributor[] = [];
  const mcpByScope = new Map<ScopeTag | null, number>();

  for (const item of items) {
    if (!item.alwaysLoaded) continue;
    if (item.module === 'mcp') {
      mcpByScope.set(item.scope, (mcpByScope.get(item.scope) ?? 0) + 1);
      continue;
    }
    const tokens = startupContribution(item);
    if (tokens > 0) {
      contributors.push({ label: item.name, module: item.module, scope: item.scope, tokens });
    }
  }

  for (const [scope, count] of mcpByScope) {
    contributors.push({
      label: `MCP tool names (≈, ${count} server${count > 1 ? 's' : ''})`,
      module: 'mcp',
      scope,
      tokens: count * MCP_NAME_OVERHEAD_TOKENS,
    });
  }

  const total = contributors.reduce((sum, c) => sum + c.tokens, 0);
  return { total, thresholds: BUDGET_THRESHOLDS, contributors };
}
