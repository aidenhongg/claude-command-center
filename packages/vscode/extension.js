// CommandHub VS Code extension (plain CJS, no bundler). The `CommandHub: Open
// Dashboard` command starts a CommandHub server for the current workspace folder
// (held as a singleton for the window) and opens it in the external browser.
// commandhub is an ESM package; a dynamic import() loads it from this CJS host.
'use strict';

const vscode = require('vscode');

/** @type {{ url: string, close: () => Promise<void> } | undefined} */
let handle;

async function show() {
  if (!handle) {
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const { openDashboard } = await import('commandhub');
    handle = await openDashboard({ project: folder, noOpen: true });
  }
  await vscode.env.openExternal(vscode.Uri.parse(handle.url));
}

function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('commandhub.open', () =>
      show().catch((err) =>
        vscode.window.showErrorMessage(
          `CommandHub: ${err instanceof Error ? err.message : String(err)}`,
        ),
      ),
    ),
  );
}

async function deactivate() {
  if (handle) {
    await handle.close();
    handle = undefined;
  }
}

module.exports = { activate, deactivate };
