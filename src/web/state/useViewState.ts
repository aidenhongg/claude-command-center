/** In-memory view state: active view, expanded tabs, filters, search, selection. */
import { useCallback, useMemo, useState } from 'react';
import type { Authorship, Module } from '../../shared/types.js';
import type { Filters, View } from '../lib/group.js';

function toggle<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

/** What the modal shows: a scanned item, or a bare file (tab-header ⚙/✓). */
export type Selection =
  | { kind: 'item'; id: string }
  | { kind: 'file'; path: string; title: string }
  | null;

export interface UseViewState {
  view: View;
  setView: (v: View) => void;
  expanded: Set<string>;
  toggleTab: (key: string) => void;
  setExpanded: (keys: Set<string>) => void;
  /** Collapsed sidebar groups (Views/Types/Authorship); empty = all expanded. */
  collapsedGroups: Set<string>;
  toggleGroup: (id: string) => void;
  filters: Filters;
  toggleModule: (m: Module) => void;
  toggleAuthorship: (a: Authorship) => void;
  setCollisionsOnly: (v: boolean) => void;
  setHasFlag: (v: boolean) => void;
  search: string;
  setSearch: (s: string) => void;
  selection: Selection;
  setSelection: (s: Selection) => void;
  /** Project tabs ticked for deletion (forget from ~/.claude.json). */
  selectedProjects: Set<string>;
  toggleProjectSelected: (path: string) => void;
  clearProjectSelection: () => void;
}

export function useViewState(): UseViewState {
  const [view, setView] = useState<View>({ kind: 'global' });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [modules, setModules] = useState<Set<Module>>(new Set());
  const [authorships, setAuthorships] = useState<Set<Authorship>>(new Set());
  const [collisionsOnly, setCollisionsOnly] = useState(false);
  const [hasFlag, setHasFlag] = useState(false);
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState<Selection>(null);
  const [selectedProjects, setSelectedProjects] = useState<Set<string>>(new Set());

  const filters = useMemo<Filters>(
    () => ({ modules, authorships, collisionsOnly, hasFlag }),
    [modules, authorships, collisionsOnly, hasFlag],
  );

  return {
    view,
    setView,
    expanded,
    toggleTab: useCallback((key) => setExpanded((prev) => toggle(prev, key)), []),
    setExpanded,
    collapsedGroups,
    toggleGroup: useCallback((id) => setCollapsedGroups((prev) => toggle(prev, id)), []),
    filters,
    toggleModule: useCallback((m) => setModules((prev) => toggle(prev, m)), []),
    toggleAuthorship: useCallback((a) => setAuthorships((prev) => toggle(prev, a)), []),
    setCollisionsOnly,
    setHasFlag,
    search,
    setSearch,
    selection,
    setSelection,
    selectedProjects,
    toggleProjectSelected: useCallback(
      (path) => setSelectedProjects((prev) => toggle(prev, path)),
      [],
    ),
    clearProjectSelection: useCallback(() => setSelectedProjects(new Set()), []),
  };
}
