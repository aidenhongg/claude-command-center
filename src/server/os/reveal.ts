/**
 * Open the OS file manager at a path (SPEC §8 — the editor's "show in file
 * manager" button). Platform + spawn are injected so the route is testable
 * without launching a real UI.
 *  - win32: `explorer.exe /select,<path>` — highlights the file. Explorer's
 *    nonzero exit codes are a known quirk and are NOT treated as failure: we
 *    resolve on a successful SPAWN and never wait for exit, so only a failed
 *    spawn (the 'error' event) rejects.
 *  - darwin: `open -R <path>` — reveals + highlights in Finder.
 *  - linux: `xdg-open <dir>` — best-effort, opens the CONTAINING folder with no
 *    highlight (there is no portable "select this file" verb — documented limit).
 * Detached + stdio ignored + unref, so the launched process never ties to ours.
 */
import { spawn as nodeSpawn } from 'node:child_process';
import { dirname } from 'node:path';

export type SpawnFn = typeof nodeSpawn;

export interface RevealOptions {
  platform?: string;
  spawn?: SpawnFn;
}

/** The platform-correct command + argv (win32 `/select,<path>` is ONE argument). */
export function revealArgv(platform: string, path: string): { cmd: string; args: string[] } {
  if (platform === 'win32') return { cmd: 'explorer.exe', args: [`/select,${path}`] };
  if (platform === 'darwin') return { cmd: 'open', args: ['-R', path] };
  return { cmd: 'xdg-open', args: [dirname(path)] };
}

export function revealInFileManager(path: string, opts: RevealOptions = {}): Promise<void> {
  const platform = opts.platform ?? process.platform;
  const spawn = opts.spawn ?? nodeSpawn;
  const { cmd, args } = revealArgv(platform, path);
  return new Promise<void>((resolve, reject) => {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
