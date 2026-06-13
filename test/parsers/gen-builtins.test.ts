/**
 * Unit tests for the shared docs→catalog parse logic
 * (src/server/harness/builtins/docs-catalog.ts, ERRORS B10/B11) — used by both
 * the codegen (scripts/gen-builtins.ts) and the runtime startup refresh. Fixtures
 * are condensed verbatim from the real pages (2026-06-12) so the regexes are
 * exercised against the true formats — MDX comments before markers, escaped
 * pipes, the [Workflow] tag, the Other-tab table — without any network. Failure
 * modes must throw (loud, never a silently shrunken catalog).
 */
import { describe, it, expect } from 'vitest';
import {
  cleanDescription,
  parseToolsTable,
  parseBundledSkills,
  parseBuiltinSubagents,
  validateCatalog,
  EXTRA_SKILL_COMMANDS,
} from '../../src/server/harness/builtins/docs-catalog.js';

const TOOLS_MD = `# Tools reference

Intro prose.

| Tool                   | Description                                                                                | Permission Required |
| :--------------------- | :----------------------------------------------------------------------------------------- | :------------------ |
| \`Agent\`                | Spawns a [subagent](/en/sub-agents) with its own context window to handle a task. See [Agent tool behavior](#agent-tool-behavior) | No                  |
| \`TodoWrite\`            | {/* min-version: 2.1.142 */}Manages the session task checklist. Disabled by default as of v2.1.142 | No                  |
| \`Bash\`                 | Executes shell commands in your environment. See [Bash tool behavior](#bash-tool-behavior) | Yes                 |

## Next section
`;

const COMMANDS_MD = `# Commands

| Command                                                                            | Purpose |
| :--------------------------------------------------------------------------------- | :------- |
| \`/code-review [low\\|medium] [target]\` | **[Skill](/en/skills#bundled-skills).** Review the current diff for correctness bugs. Pass \`--fix\` to apply findings |
| \`/simplify [target]\` | {/* min-version: 2.1.154 */}**[Skill](/en/skills#bundled-skills).** Review the changed code for cleanup opportunities and apply the fixes. From v2.1.154 more text |
| \`/deep-research <question>\` | **[Workflow](/en/workflows#bundled-workflows).** Fan out web searches on a question. Requires the [WebSearch tool](/en/tools-reference) |
| \`/review [PR]\` | Review a pull request locally in your current session. For a deeper review, see [\`/code-review ultra\`](/en/ultrareview) |
| \`/security-review\` | Analyze pending changes on the current branch for security vulnerabilities |
| \`/init\` | Initialize project with a \`CLAUDE.md\` guide. Set \`CLAUDE_CODE_NEW_INIT=1\` for an interactive flow |
| \`/schedule [description]\` | Create, update, list, or run [routines](/en/routines), which execute on cloud infrastructure |
| \`/help\` | Show help and available commands |
`;

const SUBAGENTS_MD = `# Subagents

Prose about subagents.

## Built-in subagents

Claude Code includes built-in subagents.

<Tabs>
  <Tab title="Explore">
    A fast, read-only agent optimized for searching and analyzing codebases.

    * **Model**: Haiku (fast, low-latency)
    * **Tools**: Read-only tools
  </Tab>

  <Tab title="General-purpose">
    A capable agent for complex, multi-step tasks that require both exploration and action.

    * **Model**: Inherits from main conversation
    * **Tools**: All tools
  </Tab>

  <Tab title="Other">
    Additional helper agents.

    | Agent             | Model  | When Claude uses it                                      |
    | :---------------- | :----- | :------------------------------------------------------- |
    | statusline-setup  | Sonnet | When you run \`/statusline\` to configure your status line |
    | claude-code-guide | Haiku  | When you ask questions about Claude Code features        |
  </Tab>
</Tabs>

## Quickstart: create your first subagent
`;

describe('cleanDescription', () => {
  it('strips MDX comments, unwraps links, drops See-sentences, keeps the first sentence', () => {
    expect(
      cleanDescription(
        'Spawns a [subagent](/en/sub-agents) with its own context window to handle a task. See [Agent tool behavior](#x)',
      ),
    ).toBe('Spawns a subagent with its own context window to handle a task.');
    expect(cleanDescription('{/* min-version: 2.1.142 */}Manages the checklist. More text.')).toBe(
      'Manages the checklist.',
    );
    expect(cleanDescription('Single line without trailing period')).toBe(
      'Single line without trailing period',
    );
    expect(cleanDescription('Run `/batch migrate [a\\|b]` **now**')).toBe(
      'Run /batch migrate [a|b] now',
    );
  });

  it('caps a runaway (poisoned-docs) description but never truncates real ones', () => {
    // a real one-sentence description (well under the cap) is returned verbatim
    const real = 'Spawns a subagent with its own context window to handle a task.';
    expect(cleanDescription(real)).toBe(real);
    // a compromised docs cell with no sentence break and kilobytes of text is
    // bounded (SPEC §11.1) — capped + ellipsis, not the full payload.
    const out = cleanDescription('A'.repeat(5000));
    expect(out.length).toBeLessThanOrEqual(301); // 300 chars + the …
    expect(out.endsWith('…')).toBe(true);
  });
});

describe('parseToolsTable', () => {
  it('parses every row with cleaned names and descriptions', () => {
    const tools = parseToolsTable(TOOLS_MD);
    expect(tools.map((t) => t.name)).toEqual(['Agent', 'TodoWrite', 'Bash']);
    expect(tools[0]?.description).toBe(
      'Spawns a subagent with its own context window to handle a task.',
    );
    expect(tools[1]?.description).toBe('Manages the session task checklist.');
  });

  it('throws loudly when the table header is missing', () => {
    expect(() => parseToolsTable('# nothing here')).toThrow(/table header not found/);
  });
});

describe('parseBundledSkills', () => {
  it('takes [Skill]/[Workflow]-tagged rows plus the EXTRA_SKILL_COMMANDS rows, never others', () => {
    const skills = parseBundledSkills(COMMANDS_MD);
    const names = skills.map((s) => s.name).sort();
    expect(names).toEqual([
      'code-review',
      'deep-research',
      'init',
      'review',
      'schedule',
      'security-review',
      'simplify',
    ]);
    expect(names).not.toContain('help'); // untagged, not in the supplement
    // marker stripped; description cleaned to the first sentence
    expect(skills.find((s) => s.name === 'code-review')?.description).toBe(
      'Review the current diff for correctness bugs.',
    );
    // min-version comment BEFORE the marker (the /simplify shape) still tags
    expect(skills.find((s) => s.name === 'simplify')?.description).toBe(
      'Review the changed code for cleanup opportunities and apply the fixes.',
    );
    // supplement rows keep their docs description
    expect(skills.find((s) => s.name === 'review')?.description).toBe(
      'Review a pull request locally in your current session.',
    );
  });

  it('throws loudly when a supplement name leaves the docs table (forced review)', () => {
    const withoutReview = COMMANDS_MD.replace(/^\| `\/review.*\n/m, '');
    expect(() => parseBundledSkills(withoutReview)).toThrow(/review/);
    expect(EXTRA_SKILL_COMMANDS).toContain('review');
  });
});

describe('parseBuiltinSubagents', () => {
  it('parses named tabs and the Other-tab table, normalized to runtime names', () => {
    const agents = parseBuiltinSubagents(SUBAGENTS_MD);
    expect(agents.map((a) => a.name).sort()).toEqual([
      'Explore',
      'claude-code-guide', // Other-table row — ships verbatim from the docs
      'general-purpose', // docs tab "General-purpose" → the Agent(...) deny spelling
      'statusline-setup',
    ]);
    expect(agents.find((a) => a.name === 'Explore')).toMatchObject({
      description: 'A fast, read-only agent optimized for searching and analyzing codebases.',
      model: 'Haiku (fast, low-latency)',
    });
    expect(agents.find((a) => a.name === 'statusline-setup')?.model).toBe('Sonnet');
    // Other-table rows ship verbatim — name, description, and model all docs-sourced
    expect(agents.find((a) => a.name === 'claude-code-guide')).toMatchObject({
      description: 'When you ask questions about Claude Code features',
      model: 'Haiku',
    });
  });

  it('throws loudly when the section or a tab shape is missing', () => {
    expect(() => parseBuiltinSubagents('# no section')).toThrow(/Built-in subagents/);
    const noModel = SUBAGENTS_MD.replace(/^\s*\* \*\*Model\*\*: Haiku.*\n/m, '');
    expect(() => parseBuiltinSubagents(noModel)).toThrow(/Explore/);
  });

  it('throws loudly when a rename-map key leaves the docs (forced review)', () => {
    // SUBAGENT_DOCS_TO_RUNTIME maps the docs casing `General-purpose` → `general-purpose`.
    // If the docs ever change that tab title, the stale key must fail the generation
    // until it's deleted — the map can never silently drift from the documented surface.
    const docsRenamed = SUBAGENTS_MD.replace(
      '<Tab title="General-purpose">',
      '<Tab title="general-purpose">',
    );
    expect(() => parseBuiltinSubagents(docsRenamed)).toThrow(/General-purpose/);
  });
});

describe('validateCatalog', () => {
  const ok = { name: 'Bash', description: 'runs commands' };
  it('rejects shrunken lists, bad names, duplicates, and empty descriptions', () => {
    expect(() => validateCatalog('t', [ok], 2)).toThrow(/only 1 entries/);
    expect(() => validateCatalog('t', [{ ...ok, name: '../evil' }], 1)).toThrow(/invalid name/);
    expect(() => validateCatalog('t', [ok, ok], 1)).toThrow(/duplicate/);
    expect(() => validateCatalog('t', [{ ...ok, description: '' }], 1)).toThrow(
      /empty description/,
    );
    expect(() => validateCatalog('t', [ok], 1)).not.toThrow();
  });
});
