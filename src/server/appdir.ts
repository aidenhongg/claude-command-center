/**
 * The app's own state directory (~/.commandhub) — backups + logs. Always outside
 * ~/.claude (SPEC §6/§11.5). Directories are created lazily by their writers
 * (backup.ts mkdirs the backup store; the logger mkdirs the log dir), so nothing
 * is created until first use.
 */
import { join } from 'node:path';

export interface AppDir {
  root: string;
  backups: string;
  logs: string;
  /** ~/.commandhub/builtins.json — the at-most-daily docs-catalog refresh cache (D1). */
  builtinsCache: string;
}

export function makeAppDir(appHome: string): AppDir {
  return {
    root: appHome,
    backups: join(appHome, 'backups'),
    logs: join(appHome, 'logs'),
    builtinsCache: join(appHome, 'builtins.json'),
  };
}

export function logFilePath(appDir: AppDir, isoDate: string): string {
  return join(appDir.logs, `commandhub-${isoDate}.log`);
}
