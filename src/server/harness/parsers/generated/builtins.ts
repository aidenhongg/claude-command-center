/**
 * GENERATED FILE — do not edit. Regenerate with `npm run gen:builtins`
 * (scripts/gen-builtins.ts) on Claude Code updates. Source: the official docs
 * tables (tools-reference.md, commands.md, sub-agents.md). The docs are the
 * *documented* surface, not a per-session guarantee (ERRORS B10/B11).
 */
export const BUILTINS_SOURCE = 'claude-docs (code.claude.com/docs/en) @ 2026-06-12';

export interface BuiltinEntry {
  name: string;
  description: string;
}
export interface BuiltinSubagentEntry extends BuiltinEntry {
  model: string;
}

export const BUILTIN_TOOLS: readonly BuiltinEntry[] = [
  {"name":"Agent","description":"Spawns a subagent with its own context window to handle a task."},
  {"name":"AskUserQuestion","description":"Asks multiple-choice questions to gather requirements or clarify ambiguity"},
  {"name":"Bash","description":"Executes shell commands in your environment."},
  {"name":"CronCreate","description":"Schedules a recurring or one-shot prompt within the current session."},
  {"name":"CronDelete","description":"Cancels a scheduled task by ID"},
  {"name":"CronList","description":"Lists all scheduled tasks in the session"},
  {"name":"Edit","description":"Makes targeted edits to specific files."},
  {"name":"EnterPlanMode","description":"Switches to plan mode to design an approach before coding"},
  {"name":"EnterWorktree","description":"Creates an isolated git worktree and switches into it."},
  {"name":"ExitPlanMode","description":"Presents a plan for approval and exits plan mode"},
  {"name":"ExitWorktree","description":"Exits a worktree session and returns to the original directory."},
  {"name":"Glob","description":"Finds files based on pattern matching."},
  {"name":"Grep","description":"Searches for patterns in file contents."},
  {"name":"ListMcpResourcesTool","description":"Lists resources exposed by connected MCP servers"},
  {"name":"LSP","description":"Code intelligence via language servers: jump to definitions, find references, report type errors and warnings."},
  {"name":"Monitor","description":"Runs a command in the background and feeds each output line back to Claude, so it can react to log entries, file changes, or polled status mid-conversation."},
  {"name":"NotebookEdit","description":"Modifies Jupyter notebook cells."},
  {"name":"PowerShell","description":"Executes PowerShell commands natively."},
  {"name":"PushNotification","description":"Sends a desktop notification, and a phone push when Remote Control is connected, so a long-running task or scheduled task can reach you when you step away."},
  {"name":"Read","description":"Reads the contents of files."},
  {"name":"ReadMcpResourceTool","description":"Reads a specific MCP resource by URI"},
  {"name":"RemoteTrigger","description":"Creates, updates, runs, and lists Routines on claude.ai."},
  {"name":"ScheduleWakeup","description":"Reschedules the next iteration of a self-paced /loop."},
  {"name":"SendMessage","description":"Sends a message to an agent team teammate, or resumes a subagent by its agent ID."},
  {"name":"ShareOnboardingGuide","description":"Uploads ONBOARDING.md and returns a share link teammates can open in Claude Code."},
  {"name":"Skill","description":"Executes a skill within the main conversation"},
  {"name":"TaskCreate","description":"Creates a new task in the task list"},
  {"name":"TaskGet","description":"Retrieves full details for a specific task"},
  {"name":"TaskList","description":"Lists all tasks with their current status"},
  {"name":"TaskOutput","description":"(Deprecated) Retrieves output from a background task."},
  {"name":"TaskStop","description":"Kills a running background task by ID"},
  {"name":"TaskUpdate","description":"Updates task status, dependencies, details, or deletes tasks"},
  {"name":"TeamCreate","description":"Creates an agent team with multiple teammates."},
  {"name":"TeamDelete","description":"Disbands an agent team and cleans up teammate processes."},
  {"name":"TodoWrite","description":"Manages the session task checklist."},
  {"name":"ToolSearch","description":"Searches for and loads deferred tools when tool search is enabled"},
  {"name":"WaitForMcpServers","description":"Waits for one or more MCP servers that are still connecting in the background, so a request can use their tools without restarting the session."},
  {"name":"WebFetch","description":"Fetches content from a specified URL."},
  {"name":"WebSearch","description":"Performs web searches."},
  {"name":"Workflow","description":"Runs a dynamic workflow: a script that orchestrates many subagents in the background and returns one consolidated result"},
  {"name":"Write","description":"Creates or overwrites files."},
];

export const BUILTIN_SKILLS: readonly BuiltinEntry[] = [
  {"name":"batch","description":"Orchestrate large-scale changes across a codebase in parallel."},
  {"name":"claude-api","description":"Load Claude API reference material for your project's language (Python, TypeScript, Java, Go, Ruby, C#, PHP, or cURL) and Managed Agents reference."},
  {"name":"code-review","description":"Review the current diff for correctness bugs and for reuse, simplification, and efficiency cleanups."},
  {"name":"debug","description":"Enable debug logging for the current session and troubleshoot issues by reading the session debug log."},
  {"name":"deep-research","description":"Fan out web searches on a question, fetch and cross-check sources, and synthesize a cited report"},
  {"name":"fewer-permission-prompts","description":"Scan your transcripts for common read-only Bash and MCP tool calls, then add a prioritized allowlist to project .claude/settings.json to reduce permission prompts"},
  {"name":"init","description":"Initialize project with a CLAUDE.md guide."},
  {"name":"loop","description":"Run a prompt repeatedly while the session stays open."},
  {"name":"review","description":"Review a pull request locally in your current session."},
  {"name":"run","description":"Launch and drive your project's app to see a change working in the running app, not just in tests."},
  {"name":"run-skill-generator","description":"Teach /run and /verify how to build, launch, and drive your project's app from a clean environment by writing a per-project skill."},
  {"name":"schedule","description":"Create, update, list, or run routines, which execute on Anthropic-managed cloud infrastructure."},
  {"name":"security-review","description":"Analyze pending changes on the current branch for security vulnerabilities."},
  {"name":"simplify","description":"Review the changed code for cleanup opportunities and apply the fixes."},
  {"name":"verify","description":"Confirm a code change does what it should by building your project's app, running it, and observing the result, rather than relying on tests or type checks."},
];

export const BUILTIN_SUBAGENTS: readonly BuiltinSubagentEntry[] = [
  {"name":"claude-code-guide","description":"When you ask questions about Claude Code features","model":"Haiku"},
  {"name":"Explore","description":"A fast, read-only agent optimized for searching and analyzing codebases.","model":"Haiku (fast, low-latency)"},
  {"name":"general-purpose","description":"A capable agent for complex, multi-step tasks that require both exploration and action.","model":"Inherits from main conversation"},
  {"name":"Plan","description":"A research agent used during plan mode to gather context before presenting a plan.","model":"Inherits from main conversation"},
  {"name":"statusline-setup","description":"When you run /statusline to configure your status line","model":"Sonnet"},
];
