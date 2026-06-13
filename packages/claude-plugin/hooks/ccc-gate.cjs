#!/usr/bin/env node
// CommandHub /CCC gate — a UserPromptSubmit hook. Runs on EVERY prompt and exits
// instantly unless the prompt is exactly `/CCC` (optionally `/commandhub:CCC`),
// with optional trailing text. Dependency-free.
//
//   /CCC            → open the dashboard and BLOCK the prompt (the LLM never runs)
//   /CCC <rest>     → open the dashboard, then allow the prompt; Claude Code
//                     expands the /CCC command, whose body is `$ARGUMENTS`, so the
//                     model receives only <rest> — never the /CCC prefix
//   anything else   → exit 0 immediately (no-op)
'use strict';

const { spawn } = require('node:child_process');

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', () => resolve(''));
  });
}

function openDashboard() {
  // `npx -y commandhub` re-opens an already-running dashboard thanks to
  // single-instance reuse (a cold npx downloads once). Detached + ignored stdio +
  // shell (for the Windows .cmd shim) + unref, so this short-lived hook never
  // waits on it.
  const child = spawn('npx', ['-y', 'commandhub'], {
    detached: true,
    stdio: 'ignore',
    shell: true,
  });
  child.unref();
}

(async () => {
  let prompt = '';
  try {
    prompt = String(JSON.parse(await readStdin()).prompt || '').trim();
  } catch {
    process.exit(0); // unparseable input is not ours — let the prompt through
  }

  const match = /^\/(?:commandhub:)?CCC(\s[\s\S]*)?$/.exec(prompt);
  if (!match) process.exit(0); // not a /CCC prompt

  openDashboard();

  if (match[1] === undefined) {
    // Bare /CCC → erase the prompt; the LLM never processes anything.
    process.stdout.write(
      JSON.stringify({ decision: 'block', reason: 'CommandHub dashboard opened.' }),
    );
  }
  // /CCC <rest> → exit 0 (allow); the /CCC command strips the prefix via $ARGUMENTS.
  process.exit(0);
})();
