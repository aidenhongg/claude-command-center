import type { ScopeTag } from '../../shared/types.js';
import { SCOPE_LABELS } from '../lib/format.js';

export function ScopeBadge({ scope }: { scope: ScopeTag }) {
  return (
    <span className="badge" data-scope={scope}>
      {SCOPE_LABELS[scope]}
    </span>
  );
}
