/**
 * Security signals (SPEC §9.4) — visibility, not a guarantee. Table-driven
 * heuristics scan hook/MCP command strings; MCP also flags auto-approval and
 * remote URLs. Runs before redaction so it sees real values (the scanned fields
 * are commands/URLs, not the redacted `env` secrets).
 */
import type { Flag, HarnessItem } from '../../../shared/types.js';
import { SECURITY_HEURISTICS } from '../../../shared/constants.js';

function scanCommand(text: string, subject: string): Flag[] {
  const flags: Flag[] = [];
  for (const h of SECURITY_HEURISTICS) {
    if (h.pattern.test(text)) {
      flags.push({ kind: 'security', severity: h.severity, message: `${subject} ${h.message}` });
    }
  }
  return flags;
}

export function applyFlags(items: HarnessItem[]): void {
  for (const item of items) {
    if (item.module === 'hook') {
      const command =
        typeof item.meta['command'] === 'string' ? (item.meta['command'] as string) : '';
      item.flags.push(...scanCommand(command, 'hook'));
    } else if (item.module === 'mcp') {
      const parts = [
        item.meta['command'],
        ...(Array.isArray(item.meta['args']) ? item.meta['args'] : []),
      ]
        .filter((p): p is string => typeof p === 'string')
        .join(' ');
      item.flags.push(...scanCommand(parts, 'MCP server'));
      if (item.meta['autoApprove']) {
        item.flags.push({
          kind: 'security',
          severity: 'warn',
          message: 'MCP server auto-approves tool calls',
        });
      }
      if (item.meta['transport'] === 'remote' || item.meta['url'] != null) {
        item.flags.push({ kind: 'security', severity: 'info', message: 'remote MCP server' });
      }
    }
  }
}
