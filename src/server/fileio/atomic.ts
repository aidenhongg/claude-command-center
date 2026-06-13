/**
 * Atomic write (SPEC §8.2 step 4): write to a temp file in the SAME directory,
 * fsync, then rename over the original — so a crash mid-write never leaves a
 * truncated config file.
 */
import { mkdir, open, rename } from 'node:fs/promises';
import { dirname, join, basename } from 'node:path';

export async function writeAtomic(path: string, content: string): Promise<void> {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${basename(path)}.${process.pid}.${Date.now()}.tmp`);
  const handle = await open(tmp, 'w');
  try {
    await handle.writeFile(content, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmp, path);
}
