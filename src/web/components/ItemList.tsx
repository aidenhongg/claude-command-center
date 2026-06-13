/**
 * The per-tab section renderer: module sections in fixed order, each with its
 * count and — for creatable modules — an Add button (these sections render even
 * at count 0, which is what makes Workflows/Memory visibly first-class).
 */
import type { HarnessItem, ProjectRef } from '../../shared/types.js';
import type { Tab, View } from '../lib/group.js';
import { ItemRow } from './ItemRow.js';
import { AddItem } from './AddItem.js';

interface Props {
  tab: Tab;
  view: View;
  projects: ProjectRef[];
  onOpen: (item: HarnessItem) => void;
  onCreated: (path: string) => void;
  onChanged: () => void;
  onError: (message: string) => void;
}

export function ItemList({ tab, view, projects, onOpen, onCreated, onChanged, onError }: Props) {
  if (!tab.sections.length) return <p className="notice">No items match the current filters.</p>;
  return (
    <>
      {tab.sections.map((s) => (
        <section key={s.module} className="section">
          <h2>
            {s.label} <span className="count">{s.items.length}</span>
            {s.create && <AddItem module={s.module} target={s.create} onCreated={onCreated} />}
          </h2>
          {s.items.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              view={view}
              tabKey={tab.key}
              projects={projects}
              onOpen={onOpen}
              onChanged={onChanged}
              onError={onError}
            />
          ))}
        </section>
      ))}
    </>
  );
}
