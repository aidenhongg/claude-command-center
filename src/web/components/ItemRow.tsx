/**
 * One inventory row: name · authorship badge (≠ user) · scope badge (non-null) ·
 * project chip (when the tab doesn't already imply the binding) · desc · flags ·
 * tokens · row actions. The Disable/Enable toggle renders only in project views
 * for modules with a real Claude Code mechanism (locked + tooltip when the
 * disable comes from another config file); Delete renders for items that own an
 * editable backing file. Action buttons stopPropagation so the row still opens
 * the editor.
 */
import type { HarnessItem, ProjectRef } from '../../shared/types.js';
import { DISABLE_MECHANISMS } from '../../shared/constants.js';
import { MODULE_ICONS, formatTokens, projectColor, projectName } from '../lib/format.js';
import type { View } from '../lib/group.js';
import { deleteFile, toggleItem, ApiError } from '../api.js';
import { ScopeBadge } from './ScopeBadge.js';
import { AuthorshipBadge } from './AuthorshipBadge.js';
import { FlagBadges } from './FlagBadges.js';

interface Props {
  item: HarnessItem;
  view: View;
  tabKey: string;
  projects: ProjectRef[];
  onOpen: (item: HarnessItem) => void;
  onChanged: () => void;
  onError: (message: string) => void;
}

/** Items that share a backing file (hook/MCP entries). */
function isFragment(item: HarnessItem): boolean {
  return item.module === 'hook' || item.module === 'mcp';
}

function deleteBlockedReason(item: HarnessItem): string {
  if (item.module === 'hook' || item.module === 'mcp' || isFragment(item))
    return 'Lives inside a config file — edit the backing file.';
  return item.editReason ?? 'Read-only.';
}

export function ItemRow({ item, view, tabKey, projects, onOpen, onChanged, onError }: Props) {
  const desc =
    typeof item.meta['description'] === 'string' ? (item.meta['description'] as string) : '';
  // The desc/body split marks "description always-loaded, body on-demand"
  // (skills + commands, SPEC §7.1) — render both portions when present.
  const tokenLabel =
    item.descriptionTokens != null
      ? `${formatTokens(item.descriptionTokens)} / ${formatTokens(item.bodyTokens ?? 0)}`
      : formatTokens(item.tokens);

  const showChip = item.projectPath !== null && tabKey !== `project:${item.projectPath}`;
  const deletable = item.editable && item.filePath !== null && !isFragment(item);

  const inProjectView = view.kind === 'project';
  // No toggles in a state-only (home) project view: its settings.local.json is
  // the personal-machine local file, so a "per-project" disable there would be
  // a global disable wearing a project label.
  const stateOnlyView =
    inProjectView && projects.find((p) => p.path === view.path)?.stateOnly === true;
  const hasMechanism = item.module in DISABLE_MECHANISMS;
  const disabledEntry = inProjectView ? item.disabled?.[view.path] : undefined;
  const isDisabled = disabledEntry !== undefined;
  const locked = disabledEntry?.kind === 'other-config';
  // Grey = inactive for any reason — per-project disable, or a global reason
  // (item.inactive, e.g. an undescribed subagent); the row text says which.
  const isInactive = item.inactive != null;

  async function handleToggle(e: React.MouseEvent) {
    e.stopPropagation();
    if (view.kind !== 'project') return;
    try {
      await toggleItem({
        module: item.module,
        name: item.name,
        projectPath: view.path,
        disabled: !isDisabled,
      });
      onChanged();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : String(err));
    }
  }

  async function handleDelete(e: React.MouseEvent) {
    e.stopPropagation();
    if (!item.filePath) return;
    const what =
      item.module === 'skill' ? `the skill '${item.name}' (its whole folder)` : item.name;
    if (!window.confirm(`Delete ${what}? A backup is kept under ~/.commandhub.`)) return;
    try {
      await deleteFile(item.filePath);
      onChanged();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : String(err));
    }
  }

  return (
    <div
      className="item-row"
      role="button"
      tabIndex={0}
      data-disabled={isDisabled || isInactive || undefined}
      onClick={() => onOpen(item)}
      onKeyDown={(e) => {
        // role=button activates on Enter AND Space; only when the row itself is
        // focused (not a bubbled key from the Disable/Enable/✕ buttons).
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onOpen(item);
        }
      }}
      title={item.filePath ?? 'Built into Claude Code'}
    >
      <span className="icon">{MODULE_ICONS[item.module]}</span>
      <span className={`name ${item.editable ? '' : 'ro'}`.trim()}>{item.name}</span>
      <AuthorshipBadge authorship={item.authorship} />
      {item.scope && <ScopeBadge scope={item.scope} />}
      {showChip && item.projectPath && (
        <span
          className="chip"
          style={{ background: projectColor(item.projectPath, projects) }}
          title={item.projectPath}
        >
          {projectName(item.projectPath, projects)}
        </span>
      )}
      <span className="desc">{desc || (item.inactive && <em>{item.inactive}</em>)}</span>
      <FlagBadges flags={item.flags} />
      <span className="tokens">{tokenLabel}</span>
      <span className="row-actions">
        {inProjectView && !stateOnlyView && hasMechanism && (
          <button
            className="btn small"
            disabled={locked}
            title={
              locked
                ? `Disabled by ${disabledEntry?.source ?? 'another settings file'} — edit that file to change.`
                : isDisabled
                  ? 'Re-enable for this project (removes the settings.local.json entry)'
                  : 'Disable for this project (writes to settings.local.json)'
            }
            onClick={(e) => void handleToggle(e)}
          >
            {isDisabled ? 'Enable' : 'Disable'}
          </button>
        )}
        {deletable ? (
          <button
            className="btn small danger"
            title="Delete (a backup is kept)"
            onClick={(e) => void handleDelete(e)}
          >
            ✕
          </button>
        ) : (
          <button className="btn small" disabled title={deleteBlockedReason(item)}>
            ✕
          </button>
        )}
      </span>
    </div>
  );
}
