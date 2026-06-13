/**
 * Accordion of view tabs (Personal · per-project). Headers carry the tab color
 * token (light blue for personal, the project's pastel otherwise); clicking
 * toggles the body, which is the per-tab ItemList. Every header carries two
 * actions: ⚙ opens the tab's settings.json, ✓ its settings.local.json (the
 * permissions file) — both open by path, blank when the file doesn't exist yet.
 * The header is a div[role=button] (nested real buttons inside a <button> are
 * invalid HTML); inner actions stopPropagation.
 */
import type { HarnessItem, ProjectRef, SettingsFilePair } from '../../shared/types.js';
import type { Tab, View } from '../lib/group.js';
import { ItemList } from './ItemList.js';

interface Props {
  tabs: Tab[];
  view: View;
  projects: ProjectRef[];
  personalSettingsFiles: SettingsFilePair | null;
  expanded: Set<string>;
  onToggleTab: (key: string) => void;
  onOpen: (item: HarnessItem) => void;
  onOpenFile: (file: { path: string; title: string }) => void;
  onCreated: (path: string) => void;
  onChanged: () => void;
  onError: (message: string) => void;
}

export function Tabs({
  tabs,
  view,
  projects,
  personalSettingsFiles,
  expanded,
  onToggleTab,
  onOpen,
  onOpenFile,
  onCreated,
  onChanged,
  onError,
}: Props) {
  return (
    <>
      {tabs.map((tab) => {
        const open = expanded.has(tab.key);
        const project = tab.projectPath
          ? (projects.find((p) => p.path === tab.projectPath) ?? null)
          : null;
        const files = tab.projectPath ? (project?.settingsFiles ?? null) : personalSettingsFiles;
        if (!files) {
          // Programming error — never render buttons that would silently no-op.
          console.error(`no settings file pair for tab '${tab.key}'`);
        }
        const openFile = (e: React.MouseEvent, path: string, name: string) => {
          e.stopPropagation();
          onOpenFile({ path, title: `${name} — ${tab.label}` });
        };
        return (
          <section key={tab.key} className="tab">
            <div
              className="tab-header"
              role="button"
              tabIndex={0}
              style={{ background: tab.color }}
              onClick={() => onToggleTab(tab.key)}
              onKeyDown={(e) => {
                // role=button activates on Enter AND Space; only when the header
                // itself is focused (not a bubbled key from the checkbox/⚙/✓).
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onToggleTab(tab.key);
                }
              }}
            >
              <span className="caret">{open ? '▾' : '▸'}</span>
              <span className="tab-label">{tab.label}</span>
              <span className="count">{tab.count}</span>
              {files && (
                <span className="tab-actions">
                  <button
                    className="btn small"
                    title="Settings (settings.json)"
                    onClick={(e) => openFile(e, files.settings, 'settings.json')}
                  >
                    ⚙
                  </button>
                  <button
                    className="btn small"
                    title="Permissions (settings.local.json)"
                    onClick={(e) => openFile(e, files.settingsLocal, 'settings.local.json')}
                  >
                    ✓
                  </button>
                </span>
              )}
            </div>
            {open && (
              <div className="tab-body">
                <ItemList
                  tab={tab}
                  view={view}
                  projects={projects}
                  onOpen={onOpen}
                  onCreated={onCreated}
                  onChanged={onChanged}
                  onError={onError}
                />
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
