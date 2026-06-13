import type { Authorship } from '../../shared/types.js';
import { AUTHORSHIP_LABELS } from '../lib/format.js';

/** Outline badge for non-user authorship (user items render no badge). */
export function AuthorshipBadge({ authorship }: { authorship: Authorship }) {
  if (authorship === 'user') return null;
  return (
    <span className="badge authorship" data-authorship={authorship}>
      {AUTHORSHIP_LABELS[authorship]}
    </span>
  );
}
