/**
 * Per-project disabled state (edit #6), computed from real Claude Code config —
 * never a dashboard-only fiction. For each project the settings stack is read in
 * precedence order (managed → project local → project → personal local →
 * personal; SPEC settings precedence) and each mechanismed item gets
 * `disabled[P]` when a mechanism entry disables it there:
 *   `local-toggle`  — the entry sits in that project's settings.local.json in
 *                     the CommandHub-managed form (the toggle can undo it);
 *   `other-config`  — any other file (toggle locked; `source` names the file).
 *
 * The pass works off the settings items' retained meta (one read, done by the
 * settings parser). The toggle route reuses the same stack/cause helpers with a
 * fresh disk read. A malformed settings file simply contributes nothing here —
 * the settings parser already recorded the INVALID_JSON diagnostic.
 */
import { z } from 'zod';
import type { HarnessItem, Module } from '../../../shared/types.js';
import { DISABLE_MECHANISMS, type DisableMechanism } from '../../../shared/constants.js';
import type { Roots } from '../../../shared/types.js';
import { settingsFiles } from '../paths.js';
import type { SafeReadFn } from '../parsers/read.js';

/** The settings fragments the mechanisms live in (everything else ignored). */
export const MechanismFragmentsSchema = z
  .object({
    skillOverrides: z.record(z.string()).optional(),
    permissions: z
      .object({ deny: z.array(z.string()).optional() })
      .passthrough()
      .optional(),
    disabledMcpjsonServers: z.array(z.string()).optional(),
  })
  .passthrough();
export type MechanismFragments = z.infer<typeof MechanismFragmentsSchema>;

export interface StackEntry {
  path: string;
  /** True for `<P>/.claude/settings.local.json` — the file toggles manage. */
  isProjectLocal: boolean;
  data: MechanismFragments;
}

export interface DisableCause {
  entry: StackEntry;
  disabled: boolean;
}

export function mechanismFor(module: Module): DisableMechanism | null {
  return module in DISABLE_MECHANISMS
    ? DISABLE_MECHANISMS[module as keyof typeof DISABLE_MECHANISMS]
    : null;
}

const agentDenyRule = (name: string): string => `Agent(${name})`;

/**
 * Walk the stack in precedence order and return the entry that decides this
 * item's state, or null when nothing mentions it (= enabled).
 * `skillOverrides` is a keyed override (an explicit `"on"` re-enables, so the
 * first definition wins); deny lists are additive (any mention disables).
 */
export function findCause(
  stack: StackEntry[],
  mechanism: DisableMechanism,
  name: string,
): DisableCause | null {
  for (const entry of stack) {
    if (mechanism === 'skill-override') {
      const value = entry.data.skillOverrides?.[name];
      if (value !== undefined) return { entry, disabled: value === 'off' };
    } else if (mechanism === 'agent-deny' || mechanism === 'tool-deny') {
      const rule = mechanism === 'agent-deny' ? agentDenyRule(name) : name;
      if (entry.data.permissions?.deny?.includes(rule)) return { entry, disabled: true };
    } else {
      if (entry.data.disabledMcpjsonServers?.includes(name)) return { entry, disabled: true };
    }
  }
  return null;
}

/** Mutate a settings.local.json object to add the disable entry for an item. */
export function applyDisable(
  json: Record<string, unknown>,
  mechanism: DisableMechanism,
  name: string,
): void {
  if (mechanism === 'skill-override') {
    const overrides = (json['skillOverrides'] ??= {}) as Record<string, unknown>;
    overrides[name] = 'off';
  } else if (mechanism === 'agent-deny' || mechanism === 'tool-deny') {
    const permissions = (json['permissions'] ??= {}) as Record<string, unknown>;
    const deny = (permissions['deny'] ??= []) as unknown[];
    const rule = mechanism === 'agent-deny' ? agentDenyRule(name) : name;
    if (!deny.includes(rule)) deny.push(rule);
  } else {
    const list = (json['disabledMcpjsonServers'] ??= []) as unknown[];
    if (!list.includes(name)) list.push(name);
  }
}

/** Mutate a settings.local.json object to remove the CommandHub-written entry. */
export function removeDisable(
  json: Record<string, unknown>,
  mechanism: DisableMechanism,
  name: string,
): void {
  if (mechanism === 'skill-override') {
    const overrides = json['skillOverrides'] as Record<string, unknown> | undefined;
    if (overrides) {
      delete overrides[name];
      if (Object.keys(overrides).length === 0) delete json['skillOverrides'];
    }
  } else if (mechanism === 'agent-deny' || mechanism === 'tool-deny') {
    const permissions = json['permissions'] as Record<string, unknown> | undefined;
    const deny = permissions?.['deny'];
    if (permissions && Array.isArray(deny)) {
      const rule = mechanism === 'agent-deny' ? agentDenyRule(name) : name;
      permissions['deny'] = deny.filter((r) => r !== rule);
      if ((permissions['deny'] as unknown[]).length === 0) delete permissions['deny'];
      if (Object.keys(permissions).length === 0) delete json['permissions'];
    }
  } else {
    const list = json['disabledMcpjsonServers'];
    if (Array.isArray(list)) {
      json['disabledMcpjsonServers'] = list.filter((n) => n !== name);
      if ((json['disabledMcpjsonServers'] as unknown[]).length === 0)
        delete json['disabledMcpjsonServers'];
    }
  }
}

/** True when a settings file participates in project P's stack. */
type StackSlot = (item: HarnessItem, projectPath: string) => boolean;
const STACK_PRECEDENCE: StackSlot[] = [
  (i) => i.authorship === 'organization',
  (i, p) => i.scope === 'local' && i.projectPath === p,
  (i, p) => i.scope === 'project' && i.projectPath === p,
  (i) => i.scope === 'local' && i.projectPath === null,
  (i) => i.scope === 'personal',
];

/** Build project P's settings stack from the scanned settings FILE items. */
function stackFromItems(items: HarnessItem[], projectPath: string): StackEntry[] {
  const files = items.filter((i) => i.module === 'setting' && i.filePath !== null);
  const stack: StackEntry[] = [];
  for (const slot of STACK_PRECEDENCE) {
    for (const item of files) {
      if (!slot(item, projectPath)) continue;
      const parsed = MechanismFragmentsSchema.safeParse(item.meta);
      if (!parsed.success) continue; // malformed fragment — recorded by the parser
      stack.push({
        path: item.filePath as string,
        isProjectLocal: item.scope === 'local' && item.projectPath === projectPath,
        data: parsed.data,
      });
    }
  }
  return stack;
}

/** Read project P's settings stack fresh from disk (used by the toggle route). */
export async function readStackFromDisk(
  roots: Roots,
  projectPath: string,
  read: SafeReadFn,
): Promise<StackEntry[]> {
  const all = settingsFiles(roots);
  const ordered = [
    all.filter((f) => f.authorship === 'organization'),
    all.filter((f) => f.scope === 'local' && f.projectPath === projectPath),
    all.filter((f) => f.scope === 'project' && f.projectPath === projectPath),
    all.filter((f) => f.scope === 'local' && f.projectPath === null),
    all.filter((f) => f.scope === 'personal'),
  ].flat();
  const stack: StackEntry[] = [];
  for (const file of ordered) {
    const result = await read(file.path);
    if (!result.ok) continue;
    let json: unknown;
    try {
      json = JSON.parse(result.text);
    } catch {
      continue; // never compute from (or "fix") a malformed file
    }
    const parsed = MechanismFragmentsSchema.safeParse(json);
    if (!parsed.success) continue;
    stack.push({
      path: file.path,
      isProjectLocal: file.scope === 'local' && file.projectPath === projectPath,
      data: parsed.data,
    });
  }
  return stack;
}

/**
 * Fill `item.disabled[P]` for every mechanismed item visible in project P's
 * loading context (its own items + everything unbound). Mutates in place.
 */
export function computeDisabled(items: HarnessItem[], projects: string[]): void {
  const stacks = new Map<string, StackEntry[]>(projects.map((p) => [p, stackFromItems(items, p)]));
  for (const item of items) {
    const mechanism = mechanismFor(item.module);
    if (!mechanism) continue;
    const candidates = item.projectPath === null ? projects : [item.projectPath];
    for (const projectPath of candidates) {
      const stack = stacks.get(projectPath);
      if (!stack) continue;
      const cause = findCause(stack, mechanism, item.name);
      if (!cause?.disabled) continue;
      item.disabled ??= {};
      item.disabled[projectPath] = cause.entry.isProjectLocal
        ? { kind: 'local-toggle' }
        : { kind: 'other-config', source: cause.entry.path };
    }
  }
}
