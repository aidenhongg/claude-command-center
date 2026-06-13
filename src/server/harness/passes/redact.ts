/**
 * Redact pass — runs LAST. Masks secret-looking values in each item's `meta` for
 * list views only (SPEC §11.4). Raw file content via /api/file is never redacted
 * (the editor needs it; that path is loopback + token-gated).
 */
import type { HarnessItem } from '../../../shared/types.js';
import { maskSecrets } from '../../security/mask.js';

export function redactMeta(items: HarnessItem[]): void {
  for (const item of items) {
    item.meta = maskSecrets(item.meta) as Record<string, unknown>;
  }
}
