# CommandHub for Claude Desktop

A Claude Desktop extension (MCPB bundle) that exposes one tool, `open_dashboard`,
which launches the [CommandHub](https://github.com/aidenhongg/claude-command-center)
dashboard for your Claude Code harness and returns its URL.

## Build

```sh
cd packages/desktop-ext
npm run pack:mcpb           # npm install --omit=dev + @anthropic-ai/mcpb pack → commandhub.mcpb
```

For local development, point the `commandhub` dependency at the repo root
(`file:../..`) before packing. Install the resulting `commandhub.mcpb` via Claude
Desktop → **Settings → Extensions**.
