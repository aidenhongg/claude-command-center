/**
 * Read-only details popup for file-less items (built-in harness tools). The
 * EditorModal is file-centric (fetch → CodeMirror → Save/Revert); items with
 * `filePath: null` open here instead — no dead Save/Revert buttons, no doomed
 * `/api/file` calls. Reuses the existing overlay/modal classes.
 */
import type { HarnessItem } from '../../shared/types.js';
import { ScopeBadge } from './ScopeBadge.js';
import { AuthorshipBadge } from './AuthorshipBadge.js';
import { MODULE_LABELS } from '../lib/format.js';

export function DetailsModal({ item, onClose }: { item: HarnessItem; onClose: () => void }) {
  const desc =
    typeof item.meta['description'] === 'string' ? (item.meta['description'] as string) : '';

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>{item.name}</strong>
          <AuthorshipBadge authorship={item.authorship} />
          {item.scope && <ScopeBadge scope={item.scope} />}
          <span className="grow" />
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="meta">
          <span>{MODULE_LABELS[item.module]}</span>
          {item.editReason && <span className="ro-reason">🔒 {item.editReason}</span>}
        </div>
        {desc && <p className="notice">{desc}</p>}
      </div>
    </div>
  );
}
