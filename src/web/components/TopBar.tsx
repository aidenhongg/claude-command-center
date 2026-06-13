/**
 * Top bar: brand · project-view switcher (options from the scan; choosing one
 * sets the project view, clearing back to Global) · search (always scoped to
 * the current view) · per-view budget bar (hidden in Global — an all-projects
 * sum is a fiction) · live-updates-off note · issues indicator.
 */
import type { ContextBudget, ProjectRef } from '../../shared/types.js';
import type { View } from '../lib/group.js';
import { BudgetBar } from './BudgetBar.js';

interface Props {
  view: View;
  projects: ProjectRef[];
  onSelectView: (view: View) => void;
  search: string;
  onSearch: (s: string) => void;
  budget: ContextBudget | null;
  liveOff: boolean;
  onRefresh: () => void;
  issues: number;
}

export function TopBar({
  view,
  projects,
  onSelectView,
  search,
  onSearch,
  budget,
  liveOff,
  onRefresh,
  issues,
}: Props) {
  return (
    <header className="topbar">
      <span className="brand">CommandHub</span>
      <select
        className="select"
        value={view.kind === 'project' ? view.path : ''}
        onChange={(e) =>
          onSelectView(
            e.target.value ? { kind: 'project', path: e.target.value } : { kind: 'global' },
          )
        }
      >
        <option value="">Project views…</option>
        {projects.map((p) => (
          <option key={p.path} value={p.path} title={p.path}>
            {p.name}
          </option>
        ))}
      </select>
      <input
        className="search"
        placeholder="Search this view…"
        value={search}
        onChange={(e) => onSearch(e.target.value)}
      />
      <span className="grow" />
      {liveOff && (
        <span className="watch-note">
          live updates off —{' '}
          <button className="btn small" onClick={onRefresh}>
            refresh
          </button>
        </span>
      )}
      {budget ? (
        <BudgetBar budget={budget} />
      ) : (
        <span
          className="budget-empty"
          title="Startup budget is per-session: pick the Personal view or a project view to see what that session loads."
        >
          budget —
        </span>
      )}
      {issues > 0 && (
        <span className="issues" title="Diagnostics recorded during the last scan">
          ⚠ {issues} issue{issues > 1 ? 's' : ''}
        </span>
      )}
    </header>
  );
}
