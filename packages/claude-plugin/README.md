# CommandHub plugin for Claude Code

Adds the `/CCC` command, which opens the
[CommandHub](https://github.com/aidenhongg/claude-command-center) dashboard for your harness.

- `/CCC` — open the dashboard (the prompt is consumed; the model never runs).
- `/CCC <prompt>` — open the dashboard, then process `<prompt>` as a normal
  prompt (the `/CCC` prefix is stripped).

A `UserPromptSubmit` hook (`hooks/ccc-gate.cjs`) does the work; it spawns
`npx -y commandhub`, which re-uses an already-running dashboard when one exists.

## Requirements

Node.js and npm on `PATH` (the hook spawns `npx`).

## Install

Push this repository to GitHub, then in Claude Code:

```
/plugin marketplace add aidenhongg/claude-command-center
/plugin install commandhub@commandhub
```

Validate locally during development with:

```sh
claude plugin validate ./packages/claude-plugin
```
