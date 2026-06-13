/**
 * The parser registry — the single place the parser set is enumerated (§15).
 * Scan order is irrelevant; cross-cutting concerns live in the passes.
 */
import type { Parser } from './types.js';
import { skillsParser } from './skills.js';
import { commandsParser } from './commands.js';
import { workflowsParser } from './workflows.js';
import { subagentsParser } from './subagents.js';
import { hooksParser } from './hooks.js';
import { mcpParser } from './mcp.js';
import { contextParser } from './context.js';
import { memoryParser } from './memory.js';
import { pluginsParser } from './plugins.js';
import { settingsParser } from './settings.js';
import { toolsParser } from './tools.js';

export const PARSERS: readonly Parser[] = [
  skillsParser,
  commandsParser,
  workflowsParser,
  subagentsParser,
  hooksParser,
  mcpParser,
  contextParser,
  memoryParser,
  pluginsParser,
  settingsParser,
  toolsParser,
];
