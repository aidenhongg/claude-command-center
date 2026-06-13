/**
 * Sidebar: Global · Personal view switch (with counts, always visible) · Types
 * (module filter toggles over the current view) · Authorship (same interaction) ·
 * Filters (collisions / has-flag). Types and Authorship are collapsible
 * disclosures (in-memory, per session); Filters keeps its static header. Project
 * views live in the TopBar dropdown.
 */
import type { ReactNode } from 'react';
import type { HarnessItem, ProjectRef } from '../../shared/types.js';
import { AUTHORSHIPS } from '../../shared/constants.js';
import { AUTHORSHIP_LABELS, MODULE_LABELS, TYPE_FILTER_ORDER } from '../lib/format.js';
import { countBy, itemsForView } from '../lib/group.js';
import type { UseViewState } from '../state/useViewState.js';

interface Props {
  items: HarnessItem[];
  projects: ProjectRef[];
  view: UseViewState;
}

/** A collapsible sidebar group: chevron + uppercase label, hides its body when collapsed. */
function Group({
  id,
  title,
  view,
  children,
}: {
  id: string;
  title: string;
  view: UseViewState;
  children: ReactNode;
}) {
  const open = !view.collapsedGroups.has(id);
  return (
    <>
      <button className="sidebar-h" aria-expanded={open} onClick={() => view.toggleGroup(id)}>
        <span className="chev">{open ? '▾' : '▸'}</span>
        {title}
      </button>
      {open && children}
    </>
  );
}

export function Sidebar({ items, projects, view }: Props) {
  const viewItems = itemsForView(items, view.view, projects);
  const counts = countBy(viewItems, 'module');
  const authorshipCounts = countBy(viewItems, 'authorship');
  const personalCount = itemsForView(items, { kind: 'personal' }, projects).length;

  return (
    <aside className="sidebar">
      {/* Primary view switch — always visible, no disclosure (these two entries
          are self-evident and primary; a header would be noise). */}
      <ul className="navlist">
        <li>
          <button
            className={view.view.kind === 'global' ? 'active' : ''}
            onClick={() => view.setView({ kind: 'global' })}
          >
            <span>Global</span>
            <span className="count">{items.length}</span>
          </button>
        </li>
        <li>
          <button
            className={view.view.kind === 'personal' ? 'active' : ''}
            onClick={() => view.setView({ kind: 'personal' })}
          >
            <span>Personal</span>
            <span className="count">{personalCount}</span>
          </button>
        </li>
      </ul>

      <Group id="types" title="Types" view={view}>
        <ul className="navlist">
          {TYPE_FILTER_ORDER.map((m) => (
            <li key={m}>
              <button
                className={view.filters.modules.has(m) ? 'active' : ''}
                onClick={() => view.toggleModule(m)}
              >
                <span>{MODULE_LABELS[m]}</span>
                <span className="count">{counts.get(m) ?? 0}</span>
              </button>
            </li>
          ))}
        </ul>
      </Group>

      <Group id="authorship" title="Authorship" view={view}>
        <ul className="navlist">
          {AUTHORSHIPS.map((a) => (
            <li key={a}>
              <button
                className={view.filters.authorships.has(a) ? 'active' : ''}
                onClick={() => view.toggleAuthorship(a)}
              >
                <span>{AUTHORSHIP_LABELS[a]}</span>
                <span className="count">{authorshipCounts.get(a) ?? 0}</span>
              </button>
            </li>
          ))}
        </ul>
      </Group>

      <h3>Filters</h3>
      <label className="filter">
        <input
          type="checkbox"
          checked={view.filters.collisionsOnly}
          onChange={(e) => view.setCollisionsOnly(e.target.checked)}
        />
        Name collisions only
      </label>
      <label className="filter">
        <input
          type="checkbox"
          checked={view.filters.hasFlag}
          onChange={(e) => view.setHasFlag(e.target.checked)}
        />
        Has flag
      </label>
    </aside>
  );
}
