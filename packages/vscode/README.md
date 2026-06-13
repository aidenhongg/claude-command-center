# CommandHub for VS Code

Adds one command — **CommandHub: Open Dashboard** — that launches the
[CommandHub](https://github.com/aidenhongg/claude-command-center) dashboard for your Claude
Code harness and opens it in your browser. The dashboard scans the current
workspace folder as its project view.

## Develop

```sh
cd packages/vscode
npm install                 # uses the published `commandhub`; for local dev set the dep to file:../..
npm run package             # builds commandhub-vscode-<version>.vsix via @vscode/vsce
```

Install the resulting `.vsix` with **Extensions → … → Install from VSIX**.
Publishing to the Marketplace is a manual step (`vsce publish` with a publisher
account).
