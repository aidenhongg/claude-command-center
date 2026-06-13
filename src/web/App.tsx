/**
 * Composes the harness + view state and renders the shell: TopBar (project-view
 * switcher, view-scoped search, per-view budget), Sidebar (Global/Personal views
 * + type filters), the view's tab accordion, and the editor/details modal.
 * Defaults to the cwd project's view when the scan marks one current. After a
 * create, the new file's item is selected as soon as the rescan surfaces it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useHarness } from './state/useHarness.js';
import { useViewState } from './state/useViewState.js';
import { groupView, itemsForView, tabDefsForView, viewKey } from './lib/group.js';
import { VISIBLE_MODULES } from './lib/format.js';
import { buildBudget } from '../shared/budget.js';
import { TopBar } from './components/TopBar.js';
import { Sidebar } from './components/Sidebar.js';
import { Tabs } from './components/Tabs.js';
import { EditorModal } from './components/EditorModal.js';
import { DetailsModal } from './components/DetailsModal.js';
import { EmptyState } from './components/EmptyState.js';
import { ErrorBanner } from './components/ErrorBanner.js';
import { deleteProjects, ApiError } from './api.js';
import type { HarnessItem } from '../shared/types.js';

/** Narrow to file-backed items: those open the editor; file-less ones a details modal. */
const isFileBacked = (i: HarnessItem): i is HarnessItem & { filePath: string } =>
  i.filePath !== null;

export function App() {
  const harness = useHarness();
  const view = useViewState();
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingOpenPath, setPendingOpenPath] = useState<string | null>(null);
  const initialised = useRef(false);

  const items = useMemo(() => harness.scan?.items ?? [], [harness.scan]);
  // GUI-visible subset: data-only modules ('setting') never reach sections,
  // counts, search, or the budget pipeline.
  const visibleItems = useMemo(() => items.filter((i) => VISIBLE_MODULES.has(i.module)), [items]);
  const projects = useMemo(() => harness.scan?.projects ?? [], [harness.scan]);

  // Default view on first load: the cwd project when the scan marks one current.
  useEffect(() => {
    if (initialised.current || !harness.scan) return;
    initialised.current = true;
    const current = harness.scan.projects.find((p) => p.isCurrent);
    if (current) view.setView({ kind: 'project', path: current.path });
  }, [harness.scan, view]);

  // A view starts with its first tab open.
  const currentViewKey = viewKey(view.view);
  const { setExpanded } = view;
  useEffect(() => {
    const first = tabDefsForView(view.view, projects)[0];
    setExpanded(new Set(first ? [first.key] : []));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when the view itself changes
  }, [currentViewKey, setExpanded]);

  // After a create: select the new item once the rescan surfaces it.
  useEffect(() => {
    if (!pendingOpenPath) return;
    const created = items.find((i) => i.filePath === pendingOpenPath);
    if (created) {
      view.setSelection({ kind: 'item', id: created.id });
      setPendingOpenPath(null);
    }
  }, [items, pendingOpenPath, view]);

  const tabs = useMemo(
    () => groupView(visibleItems, view.view, projects, view.filters, view.search),
    [visibleItems, view.view, projects, view.filters, view.search],
  );
  const budget = useMemo(
    () =>
      view.view.kind === 'global'
        ? null
        : buildBudget(itemsForView(visibleItems, view.view, projects)),
    [visibleItems, view.view, projects],
  );
  const selection = view.selection;
  const selectedItem = useMemo(
    () => (selection?.kind === 'item' ? (items.find((i) => i.id === selection.id) ?? null) : null),
    [items, selection],
  );
  const issues = useMemo(
    () => (harness.scan?.diagnostics ?? []).filter((d) => d.severity !== 'info').length,
    [harness.scan],
  );

  async function handleDeleteSelectedProjects() {
    const paths = [...view.selectedProjects];
    const n = paths.length;
    const ok = window.confirm(
      `Remove ${n} project${n > 1 ? 's' : ''} from Claude Code's known-projects list ` +
        `(~/.claude.json)? Files on disk are not touched. A backup of ~/.claude.json is kept.`,
    );
    if (!ok) return;
    try {
      await deleteProjects(paths);
      view.clearProjectSelection();
      if (view.view.kind === 'project' && paths.includes(view.view.path)) {
        view.setView({ kind: 'global' });
      }
      harness.refresh();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : String(err));
    }
  }

  if (harness.loading && !harness.scan) return <div className="empty">Loading…</div>;

  const showEmpty = !!harness.scan && harness.scan.items.length === 0;
  const errorMessage = harness.error ?? actionError;

  return (
    <div className="app">
      <TopBar
        view={view.view}
        projects={projects}
        onSelectView={view.setView}
        search={view.search}
        onSearch={view.setSearch}
        selectedProjectCount={view.selectedProjects.size}
        onDeleteSelectedProjects={() => void handleDeleteSelectedProjects()}
        budget={budget}
        liveOff={harness.liveOff}
        onRefresh={harness.refresh}
        issues={issues}
      />
      {errorMessage && (
        <ErrorBanner
          message={errorMessage}
          onDismiss={() => {
            harness.clearError();
            setActionError(null);
          }}
        />
      )}
      <div className="app-body">
        <Sidebar items={visibleItems} projects={projects} view={view} />
        <main className="main">
          {showEmpty ? (
            <EmptyState />
          ) : (
            <Tabs
              tabs={tabs}
              view={view.view}
              projects={projects}
              personalSettingsFiles={harness.scan?.personalSettingsFiles ?? null}
              expanded={view.expanded}
              selectedProjects={view.selectedProjects}
              onToggleTab={view.toggleTab}
              onToggleProjectSelected={view.toggleProjectSelected}
              onOpen={(i) => view.setSelection({ kind: 'item', id: i.id })}
              onOpenFile={(f) => view.setSelection({ kind: 'file', ...f })}
              onCreated={(path) => {
                setPendingOpenPath(path);
                harness.refresh();
              }}
              onChanged={harness.refresh}
              onError={setActionError}
            />
          )}
        </main>
      </div>
      {selection?.kind === 'file' && (
        <EditorModal
          path={selection.path}
          title={selection.title}
          onClose={() => view.setSelection(null)}
          onSaved={harness.refresh}
        />
      )}
      {selectedItem &&
        (isFileBacked(selectedItem) ? (
          <EditorModal
            path={selectedItem.filePath}
            title={selectedItem.name}
            item={selectedItem}
            onClose={() => view.setSelection(null)}
            onSaved={harness.refresh}
          />
        ) : (
          <DetailsModal item={selectedItem} onClose={() => view.setSelection(null)} />
        ))}
    </div>
  );
}
