import type { Flag } from '../../shared/types.js';
import { FLAG_ICONS } from '../lib/format.js';

export function FlagBadges({ flags }: { flags: Flag[] }) {
  if (!flags.length) return null;
  return (
    <>
      {flags.map((f, i) => (
        <span key={i} className="flag" data-sev={f.severity} title={`${f.kind}: ${f.message}`}>
          {FLAG_ICONS[f.kind] ?? '•'}
        </span>
      ))}
    </>
  );
}
