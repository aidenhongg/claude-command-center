/**
 * Token pass: per-item tokens are already set by parsers (single cached read).
 * Here we flag always-loaded items whose startup contribution is unusually large
 * (SPEC §7.2 / §9.4). The contribution arithmetic lives in `shared/budget.ts`
 * (the web computes per-view budgets from the same function).
 */
import type { HarnessItem } from '../../../shared/types.js';
import { OVER_BUDGET_ITEM_TOKENS } from '../../../shared/constants.js';
import { startupContribution } from '../../../shared/budget.js';

export function flagOverBudget(items: HarnessItem[]): void {
  for (const item of items) {
    const contribution = startupContribution(item);
    if (contribution > OVER_BUDGET_ITEM_TOKENS) {
      item.flags.push({
        kind: 'over-budget',
        severity: 'warn',
        message: `always-loaded ≈${contribution} tokens`,
      });
    }
  }
}
