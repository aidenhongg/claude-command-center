/**
 * Single source of truth for the package version, resolved from package.json
 * relative to this module (works from both src/ under tsx and dist/ at runtime:
 * src/server/version.ts and dist/server/version.js both sit two levels under the
 * package root).
 */
import { createRequire } from 'node:module';

export const VERSION = (createRequire(import.meta.url)('../../package.json') as { version: string })
  .version;
