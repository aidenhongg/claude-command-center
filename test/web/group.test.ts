/** Pure view-pipeline tests (no DOM): tab membership, view scoping, sections. */
import { describe, it, expect } from 'vitest';
import {
  groupView,
  itemsForView,
  tabDefsForView,
  type Filters,
  type View,
} from '../../src/web/lib/group.js';
import { projectColor } from '../../src/web/lib/format.js';
import type { HarnessItem, ProjectRef } from '../../src/shared/types.js';

const P1 = 'C:\\proj\\alpha';
const P2 = 'C:\\proj\\beta';
const settingsFiles = (p: string) => ({
  settings: `${p}\\.claude\\settings.json`,
  settingsLocal: `${p}\\.claude\\settings.local.json`,
});
const projects: ProjectRef[] = [
  { path: P1, name: 'alpha', isCurrent: true, settingsFiles: settingsFiles(P1) },
  { path: P2, name: 'beta', isCurrent: false, settingsFiles: settingsFiles(P2) },
];

let id = 0;
function item(over: Partial<HarnessItem>): HarnessItem {
  return {
    id: `id-${id++}`,
    module: 'skill',
    name: 'x',
    authorship: 'user',
    scope: 'personal',
    projectPath: null,
    source: 'personal',
    filePath: '/x',
    editable: true,
    tokens: 10,
    alwaysLoaded: false,
    meta: {},
    flags: [],
    ...over,
  };
}

const noFilters: Filters = {
  modules: new Set(),
  authorships: new Set(),
  collisionsOnly: false,
  hasFlag: false,
};

const items: HarnessItem[] = [
  item({ name: 'personal-skill' }),
  item({ name: 'plugin-skill', authorship: 'plugin', scope: null }),
  item({ name: 'tool', module: 'tool', authorship: 'anthropic', scope: null, filePath: null }),
  item({ name: 'p1-skill', scope: 'project', projectPath: P1 }),
  item({ name: 'p2-skill', scope: 'project', projectPath: P2 }),
  item({ name: 'p1-local', module: 'context', scope: 'local', projectPath: P1 }),
  item({ name: 'unbound-local', module: 'context', scope: 'local', projectPath: null }),
  item({ name: 'hidden-setting', module: 'setting', scope: 'personal' }),
  item({ name: 'p1-ancestor', module: 'context', scope: 'ancestor', projectPath: P1 }),
];

describe('tabDefsForView', () => {
  it('orders tabs per view kind — no Local tab', () => {
    expect(tabDefsForView({ kind: 'global' }, projects).map((t) => t.label)).toEqual([
      'Personal',
      'alpha',
      'beta',
    ]);
    expect(tabDefsForView({ kind: 'personal' }, projects).map((t) => t.label)).toEqual([
      'Personal',
    ]);
    expect(tabDefsForView({ kind: 'project', path: P1 }, projects).map((t) => t.label)).toEqual([
      'alpha',
      'Personal',
    ]);
  });

  it('assigns each project a stable pastel reused everywhere', () => {
    expect(tabDefsForView({ kind: 'global' }, projects)[1]?.color).toBe(projectColor(P1, projects));
    expect(projectColor(P1, projects)).toBe('var(--project-pastel-0)');
    expect(projectColor(P2, projects)).toBe('var(--project-pastel-1)');
  });
});

describe('itemsForView', () => {
  it('personal view = personal + null-scope + unbound local (no project items)', () => {
    const names = itemsForView(items, { kind: 'personal' }, projects).map((i) => i.name);
    expect(names).toContain('personal-skill');
    expect(names).toContain('plugin-skill');
    expect(names).toContain('tool');
    expect(names).toContain('unbound-local');
    expect(names).not.toContain('p1-skill');
    expect(names).not.toContain('p1-local');
  });

  it("project view = the project's items (its local included) + personal corpus", () => {
    const names = itemsForView(items, { kind: 'project', path: P1 }, projects).map((i) => i.name);
    expect(names).toContain('p1-skill');
    expect(names).toContain('p1-local');
    expect(names).toContain('personal-skill');
    expect(names).toContain('unbound-local');
    expect(names).not.toContain('p2-skill');
  });

  it('global view covers everything', () => {
    expect(itemsForView(items, { kind: 'global' }, projects)).toHaveLength(items.length);
  });
});

describe('groupView', () => {
  it('search is scoped to the current view (edit #7)', () => {
    const view: View = { kind: 'project', path: P1 };
    const tabs = groupView(items, view, projects, noFilters, 'skill');
    const found = tabs.flatMap((t) => t.sections.flatMap((s) => s.items.map((i) => i.name)));
    expect(found).toContain('p1-skill');
    expect(found).not.toContain('p2-skill');
  });

  it('re-homes local items: project-bound → its project tab, unbound → Personal', () => {
    const tabs = groupView(items, { kind: 'global' }, projects, noFilters, '');
    const tabNames = (key: string) =>
      tabs.find((t) => t.key === key)?.sections.flatMap((s) => s.items.map((i) => i.name)) ?? [];
    expect(tabNames(`project:${P1}`)).toContain('p1-local');
    expect(tabNames('personal')).toContain('unbound-local');
    expect(tabNames(`project:${P2}`)).not.toContain('p1-local');
  });

  it('ancestor context lands in its project tab only (loads with that project)', () => {
    const tabs = groupView(items, { kind: 'global' }, projects, noFilters, '');
    const tabNames = (key: string) =>
      tabs.find((t) => t.key === key)?.sections.flatMap((s) => s.items.map((i) => i.name)) ?? [];
    expect(tabNames(`project:${P1}`)).toContain('p1-ancestor');
    expect(tabNames(`project:${P2}`)).not.toContain('p1-ancestor');
    expect(tabNames('personal')).not.toContain('p1-ancestor');
  });

  it('renders Context first in every tab (SECTION_ORDER)', () => {
    const tabs = groupView(items, { kind: 'global' }, projects, noFilters, '');
    for (const tab of tabs) {
      expect(tab.sections[0]?.module).toBe('context');
    }
  });

  it("hidden 'setting' items appear in no tab, count, or search", () => {
    const tabs = groupView(items, { kind: 'global' }, projects, noFilters, 'hidden-setting');
    expect(tabs.every((t) => t.count === 0)).toBe(true);
    expect(tabs.flatMap((t) => t.sections.flatMap((s) => s.items))).toHaveLength(0);
    expect(tabs.flatMap((t) => t.sections.map((s) => s.module))).not.toContain('setting');
  });

  it('creatable sections render at count 0 with an Add target; non-creatable hide', () => {
    const tabs = groupView(items, { kind: 'personal' }, projects, noFilters, '');
    const personalTab = tabs[0];
    const workflows = personalTab?.sections.find((s) => s.module === 'workflow');
    expect(workflows).toBeTruthy(); // visible despite zero items (edit #1)
    expect(workflows?.items).toHaveLength(0);
    expect(workflows?.create).toEqual({ scope: 'personal' });
    expect(personalTab?.sections.some((s) => s.module === 'memory')).toBe(false); // per-project only
    expect(personalTab?.sections.some((s) => s.module === 'hook')).toBe(false); // empty + not creatable
  });

  it('a project tab offers memory creation bound to that project', () => {
    const tabs = groupView(items, { kind: 'project', path: P1 }, projects, noFilters, '');
    const memory = tabs[0]?.sections.find((s) => s.module === 'memory');
    expect(memory?.create).toEqual({ scope: 'project', projectPath: P1 });
  });

  it('offers no local-scope create targets in any view', () => {
    const views: View[] = [{ kind: 'global' }, { kind: 'personal' }, { kind: 'project', path: P1 }];
    for (const view of views) {
      const creates = groupView(items, view, projects, noFilters, '')
        .flatMap((t) => t.sections.map((s) => s.create))
        .filter((c) => c !== null);
      expect(creates.every((c) => c.scope !== 'local')).toBe(true);
    }
  });

  it('null-scope items land in the Personal tab', () => {
    const tabs = groupView(items, { kind: 'global' }, projects, noFilters, '');
    const personalTab = tabs.find((t) => t.key === 'personal');
    const names = personalTab?.sections.flatMap((s) => s.items.map((i) => i.name)) ?? [];
    expect(names).toContain('plugin-skill');
    expect(names).toContain('tool');
  });

  it('authorship filter narrows like the module filter', () => {
    const filters: Filters = { ...noFilters, authorships: new Set(['plugin' as const]) };
    const tabs = groupView(items, { kind: 'global' }, projects, filters, '');
    const names = tabs.flatMap((t) => t.sections.flatMap((s) => s.items.map((i) => i.name)));
    expect(names).toEqual(['plugin-skill']);
  });
});

describe('state-only home tab (ERRORS B7)', () => {
  const HOME = 'C:\\Users\\someone';
  const projectsWithHome: ProjectRef[] = [
    ...projects,
    {
      path: HOME,
      name: 'someone',
      isCurrent: false,
      settingsFiles: settingsFiles(HOME),
      stateOnly: true,
    },
  ];
  const homeItems: HarnessItem[] = [
    ...items,
    item({ name: 'MEMORY.md', module: 'memory', scope: 'project', projectPath: HOME }),
  ];

  it('renders like a normal project tab and holds the home-bound state', () => {
    const tabs = groupView(
      homeItems,
      { kind: 'project', path: HOME },
      projectsWithHome,
      noFilters,
      '',
    );
    const homeTab = tabs[0];
    expect(homeTab?.label).toBe('someone');
    expect(homeTab?.stateOnly).toBe(true);
    const memory = homeTab?.sections.find((s) => s.module === 'memory');
    expect(memory?.items.map((i) => i.name)).toContain('MEMORY.md');
  });

  it('offers ONLY memory creation — a component create would land in the personal scope', () => {
    const tabs = groupView(
      homeItems,
      { kind: 'project', path: HOME },
      projectsWithHome,
      noFilters,
      '',
    );
    const homeTab = tabs[0];
    const creates = homeTab?.sections.filter((s) => s.create !== null) ?? [];
    expect(creates.map((s) => s.module)).toEqual(['memory']);
    expect(creates[0]?.create).toEqual({ scope: 'project', projectPath: HOME });
    // a normal project tab still offers the full creatable set
    const normalTab = groupView(
      homeItems,
      { kind: 'project', path: P1 },
      projectsWithHome,
      noFilters,
      '',
    )[0];
    expect(normalTab?.sections.filter((s) => s.create !== null).length).toBeGreaterThan(1);
  });
});
