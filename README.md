# CommandHub

A standalone, local-first dashboard to **see, understand, and quickly edit** your entire Claude Code
harness — skills, commands, workflows (saved + generated run scripts), subagents, hooks, MCP servers,
context (CLAUDE.md/rules), per-project memory, plugins, settings files (per-tab ⚙/✓ buttons), and
built-in harness tools — across your personal config and **every known project**, with an approximate
per-file token size, a click-to-edit notepad, add/delete/enable-disable actions, project forget, and
live updates.

It reads (and, on explicit user action, writes) **only local Claude Code config files**. No cloud, no
account, no telemetry, no autonomous behavior. The server binds to `127.0.0.1`; its only outbound
traffic is an at-most-daily refresh of the built-in catalog from the public Claude Code docs at
startup (`--no-docs-refresh` turns it off — see [Safety](#safety)).

## Install

CommandHub isn't on a public package registry yet, so the simplest way to install it is to **let
Claude Code do it for you**. Clone the repo, open it with Claude Code, and ask:

```sh
git clone https://github.com/aidenhongg/claude-command-center.git
cd claude-command-center
claude
```

Then tell Claude:

> **Install CommandHub.**

Claude reads the repo, installs dependencies, builds the app, and links the `commandhub` command onto
your `PATH` — after which every launch channel below works. Prefer to do it by hand? That's just
`npm install && npm run build && npm i -g .` (see [Develop](#develop)).

## Launch

Once installed, open the dashboard from whichever surface you live in:

| Channel            | How                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **Terminal**       | `commandhub`                                                                                                       |
| **Claude Code**    | `/plugin marketplace add aidenhongg/claude-command-center` → `/plugin install commandhub@commandhub`, then `/CCC`. |
| **VS Code**        | Install the extension in `packages/vscode`, then run **CommandHub: Open Dashboard**.                               |
| **Claude Desktop** | Build `packages/desktop-ext` (`npm run pack:mcpb`) → install the `.mcpb` → use the `open_dashboard` tool.          |

Each channel starts a local server on an ephemeral port and opens your browser to
`http://127.0.0.1:<port>/?t=<session-token>`. The token gates the local API (anti-CSRF). The dashboard
opens on your current project's view when the working directory is a Claude Code project, else on the
Global view; switch views from the sidebar (Global / Personal) or the project dropdown. All four
channels funnel through the same single-instance launcher, so a second launch (`/CCC`, the VS Code
command, …) deterministically re-opens the one running dashboard instead of stacking servers.

### Flags

| Flag                  | Meaning                                                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `--project <path>`    | Also scan this folder as a project and open its view (default current: cwd if it has `.claude`/`CLAUDE.md`/`.mcp.json`). |
| `--port <n>`          | Listen on a fixed port (default: ephemeral).                                                                             |
| `--no-open`           | Don't auto-open the browser.                                                                                             |
| `--no-watch`          | Disable live updates (the file watcher is on by default).                                                                |
| `--no-docs-refresh`   | Never refresh the built-in catalog from the docs (stay strictly offline).                                               |
| `--log-file`          | Write newline-delimited JSON diagnostics to `~/.commandhub/logs/`.                                                       |
| `--help`, `--version` | Usage / version.                                                                                                         |

## Develop

```sh
npm install
npm run dev        # Vite (5173) + server (7878, --dev) with HMR; open http://localhost:5173
npm run build      # build:web (Vite → dist/web) + build:server (tsc → dist)
npm start          # run the built app
npm run typecheck  # tsc --noEmit (server + web)
npm run lint       # eslint + prettier --check
npm test           # vitest
```

To put the `commandhub` command on your `PATH` from a local clone, run `npm i -g .` after a build (or
`npm link`). The Claude Code, VS Code, and Claude Desktop channels all resolve `commandhub` through
that global install.

## Safety

- **Local-only:** binds `127.0.0.1` (never `0.0.0.0`). The **only** outbound traffic is an
  at-most-daily, startup-only refresh of the built-in catalog: when the last successful refresh is
  older than noon yesterday, it first makes a bounded reachability probe of the docs host (one
  HEAD/GET) and, on success, GETs three public Claude Code docs pages (`tools-reference.md`,
  `commands.md`, `sub-agents.md`) — each response is size-capped and must stay on the docs origin
  (an oversized body or a cross-origin redirect is dropped); nothing is transmitted beyond those
  requests. It never blocks startup, is never surfaced in the GUI on failure (logged + cached only),
  and `--no-docs-refresh` restores strictly-offline operation. No analytics, no update pings.
- **Allowlist:** the API only reads/writes paths that resolve (realpath, symlink-safe) inside the
  personal `~/.claude` tree, `~/.claude.json` (read-only), every known project's
  `.claude`/`CLAUDE.md`/`CLAUDE.local.md`/`.mcp.json`, the exact `CLAUDE.md` file path in each
  ancestor directory of a known project (real sessions load these), and managed paths (read-only).
- **Write safety:** atomic write + timestamped backup (under `~/.commandhub/`, never inside
  `~/.claude/`) + JSON validation, on every mutation (save, create, delete, toggle, project forget).
  Deleting a skill backs up and removes its whole directory; revert restores it. Enable/disable
  toggles only ever edit the project's `.claude/settings.local.json`, using Claude Code's own
  mechanisms (`skillOverrides`, `permissions.deny`, `disabledMcpjsonServers`). Project _forget_ edits
  only the `projects` keys of `~/.claude.json` (backed up; files on disk are never touched).
- **Read-only:** managed/enterprise files, `~/.claude.json` (except the backed-up projects-forget
  edit above), built-in tools, and plugin files.
- **Secrets:** masked in list views; never logged; never transmitted.
