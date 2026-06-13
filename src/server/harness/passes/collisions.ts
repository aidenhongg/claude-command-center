/**
 * Tag same-(module, name) definitions that can load IN THE SAME SESSION
 * (SPEC §5.1) — informational only, NO winner is chosen. A session loads the
 * personal corpus (personal + plugin/anthropic/organization + unbound local)
 * plus at most ONE project's items, so:
 *   - unbound items collide with each other and with any single project's items;
 *   - items bound to two DIFFERENT projects never collide.
 * Excludes additive modules (SPEC §5.2): context, memory, and likewise setting
 * files and hooks — the whole settings stack loads and all matching hooks run,
 * so same names there are not competing definitions. Mutates
 * `flags`/`collisions` in place.
 */
import { basename } from 'node:path';
import type { CollisionRef, HarnessItem, Module } from '../../../shared/types.js';

const ADDITIVE_MODULES: ReadonlySet<Module> = new Set(['context', 'memory', 'setting', 'hook']);

function refLabel(ref: CollisionRef): string {
  const scope = ref.scope ?? 'shared';
  return ref.projectPath ? `${scope} (${basename(ref.projectPath)})` : scope;
}

export function tagCollisions(items: HarnessItem[], projects: string[]): void {
  const groups = new Map<string, HarnessItem[]>();
  for (const item of items) {
    if (ADDITIVE_MODULES.has(item.module)) continue;
    const key = `${item.module} ${item.name}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const unbound = group.filter((i) => i.projectPath === null);
    // One loading context per project, plus the project-less (personal) session.
    const contexts = [
      unbound,
      ...projects.map((p) => [...unbound, ...group.filter((i) => i.projectPath === p)]),
    ];
    const colliders = new Map<HarnessItem, Set<HarnessItem>>();
    for (const context of contexts) {
      if (context.length < 2) continue;
      for (const item of context) {
        let set = colliders.get(item);
        if (!set) colliders.set(item, (set = new Set()));
        for (const other of context) if (other !== item) set.add(other);
      }
    }
    for (const [item, others] of colliders) {
      const refs = new Map<string, CollisionRef>();
      for (const other of others) {
        const ref: CollisionRef = { scope: other.scope, projectPath: other.projectPath };
        refs.set(`${ref.scope} ${ref.projectPath}`, ref);
      }
      item.collisions = [...refs.values()];
      item.flags.push({
        kind: 'name-collision',
        severity: 'info',
        message: `also in: ${item.collisions.map(refLabel).join(', ')}`,
      });
    }
  }
}
