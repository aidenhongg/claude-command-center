/**
 * Pure client-side view pipeline. One scan holds the whole world; a View is a
 * pure filter over it (instant switching, and the search box is view-scoped for
 * free because search/filters apply AFTER view membership). A view renders as an
 * accordion of Tabs (Personal / per-project), each holding module Sections in
 * SECTION_ORDER (Context first); sections for creatable modules always render
 * (even empty) with an Add target.
 */
import type {
  Authorship,
  CreateScope,
  HarnessItem,
  Module,
  ProjectRef,
} from '../../shared/types.js';
import { CREATABLE_MODULES } from '../../shared/constants.js';
import { MODULE_LABELS, SECTION_ORDER, VISIBLE_MODULES, projectColor } from './format.js';

export type View = { kind: 'global' } | { kind: 'personal' } | { kind: 'project'; path: string };

export interface Filters {
  modules: Set<Module>;
  authorships: Set<Authorship>;
  collisionsOnly: boolean;
  hasFlag: boolean;
}

export interface CreateTarget {
  scope: CreateScope;
  projectPath?: string;
}

export interface Section {
  module: Module;
  label: string;
  items: HarnessItem[];
  /** Non-null = render an Add button posting to this target. */
  create: CreateTarget | null;
}

export interface TabDef {
  key: string;
  label: string;
  color: string;
  projectPath: string | null;
  /** Home-as-project tab: only state is bound to it (SPEC §4.1). */
  stateOnly: boolean;
}

export interface Tab extends TabDef {
  count: number;
  sections: Section[];
}

export function viewKey(view: View): string {
  return view.kind === 'project' ? `project:${view.path}` : view.kind;
}

/** The accordion tabs of a view, in display order. */
export function tabDefsForView(view: View, projects: ProjectRef[]): TabDef[] {
  const personal: TabDef = {
    key: 'personal',
    label: 'Personal',
    color: 'var(--tab-personal)',
    projectPath: null,
    stateOnly: false,
  };
  const projectTab = (p: ProjectRef): TabDef => ({
    key: `project:${p.path}`,
    label: p.name,
    color: projectColor(p.path, projects),
    projectPath: p.path,
    stateOnly: p.stateOnly === true,
  });
  if (view.kind === 'personal') return [personal];
  if (view.kind === 'project') {
    const p = projects.find((x) => x.path === view.path);
    return [...(p ? [projectTab(p)] : []), personal];
  }
  return [personal, ...projects.map(projectTab)];
}

/**
 * Tab membership. Personal tab = personal items PLUS all scope-null items
 * (plugin/anthropic/organization follow the user everywhere — the authorship
 * badge differentiates them) PLUS unbound local items. Project tab = that
 * project's own items, project-bound local items included (config +
 * project-bound state like memory and generated workflows) and ancestor
 * context (loads with that project's sessions). The Local/Ancestor scope
 * badges keep re-homed items distinguishable; tabs stay disjoint.
 */
export function itemInTab(item: HarnessItem, tab: TabDef): boolean {
  if (tab.projectPath !== null) {
    return (
      (item.scope === 'project' || item.scope === 'local' || item.scope === 'ancestor') &&
      item.projectPath === tab.projectPath
    );
  }
  return (
    item.scope === 'personal' ||
    item.scope === null ||
    (item.scope === 'local' && item.projectPath === null)
  );
}

/** All items visible in a view (the union of its tabs; tabs are disjoint). */
export function itemsForView(
  items: HarnessItem[],
  view: View,
  projects: ProjectRef[],
): HarnessItem[] {
  const tabs = tabDefsForView(view, projects);
  return items.filter((item) => tabs.some((tab) => itemInTab(item, tab)));
}

/** Which modules a tab can create, and where the new file lands. */
function createTarget(module: Module, tab: TabDef): CreateTarget | null {
  if (!(CREATABLE_MODULES as readonly string[]).includes(module)) return null;
  if (tab.projectPath !== null) {
    // A state-only (home) tab can create only state: a component create would
    // land in <home>/.claude — the personal scope (planCreate refuses it too).
    if (tab.stateOnly && module !== 'memory') return null;
    return { scope: 'project', projectPath: tab.projectPath };
  }
  return module === 'memory' ? null : { scope: 'personal' }; // memory is per-project state
}

function matchesSearch(item: HarnessItem, q: string): boolean {
  if (!q) return true;
  const needle = q.toLowerCase();
  if (item.name.toLowerCase().includes(needle)) return true;
  if (item.filePath?.toLowerCase().includes(needle)) return true;
  const desc = item.meta['description'];
  return typeof desc === 'string' && desc.toLowerCase().includes(needle);
}

function passesFilters(item: HarnessItem, filters: Filters, search: string): boolean {
  if (filters.modules.size && !filters.modules.has(item.module)) return false;
  if (filters.authorships.size && !filters.authorships.has(item.authorship)) return false;
  if (filters.collisionsOnly && !(item.collisions && item.collisions.length)) return false;
  if (filters.hasFlag && !item.flags.some((f) => f.kind !== 'name-collision')) return false;
  return matchesSearch(item, search);
}

/** The full pipeline: view membership → filters/search → tabs of module sections. */
export function groupView(
  items: HarnessItem[],
  view: View,
  projects: ProjectRef[],
  filters: Filters,
  search: string,
): Tab[] {
  const tabs = tabDefsForView(view, projects);
  return tabs.map((tab) => {
    const tabItems = items.filter(
      (i) =>
        VISIBLE_MODULES.has(i.module) && itemInTab(i, tab) && passesFilters(i, filters, search),
    );
    const byModule = new Map<Module, HarnessItem[]>();
    for (const item of tabItems) {
      const bucket = byModule.get(item.module);
      if (bucket) bucket.push(item);
      else byModule.set(item.module, [item]);
    }
    const sections: Section[] = [];
    for (const module of SECTION_ORDER) {
      const bucket = byModule.get(module) ?? [];
      const create = createTarget(module, tab);
      if (!bucket.length && !create) continue; // non-creatable empty sections hide
      bucket.sort((a, b) => a.name.localeCompare(b.name));
      sections.push({ module, label: MODULE_LABELS[module], items: bucket, create });
    }
    return { ...tab, count: tabItems.length, sections };
  });
}

/** Counts per module/authorship over a view's items, for the sidebar lists. */
export function countBy<K extends 'module' | 'authorship'>(
  items: HarnessItem[],
  key: K,
): Map<HarnessItem[K], number> {
  const out = new Map<HarnessItem[K], number>();
  for (const item of items) {
    out.set(item[key], (out.get(item[key]) ?? 0) + 1);
  }
  return out;
}
