// Remove the build output so `build` is deterministic and never ships orphaned
// artifacts (tsc/vite leave stale .js when a source file is renamed or removed —
// e.g. the removed `output-style` module, decision 19). Dependency-free and
// cross-platform (no rimraf, no shell rm -rf). Matches a fresh-clone build,
// where dist/ (gitignored) is absent.
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const distDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
rmSync(distDir, { recursive: true, force: true });
