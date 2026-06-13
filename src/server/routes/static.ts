/**
 * Serve the built SPA from an absolute dist/web dir with an index.html fallback
 * (no token required for assets — there are no secrets in the bundle). The
 * absolute dir + prefix check prevents path traversal.
 */
import { Hono } from 'hono';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, sep } from 'node:path';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

async function tryRead(p: string): Promise<{ buf: Buffer; ext: string } | null> {
  try {
    const st = await stat(p);
    if (!st.isFile()) return null;
    return { buf: await readFile(p), ext: extname(p).toLowerCase() };
  } catch {
    return null;
  }
}

export function staticRoutes(distDir: string): Hono {
  const app = new Hono();
  app.get('/*', async (c) => {
    const pathname = decodeURIComponent(new URL(c.req.url).pathname);
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const target = normalize(join(distDir, rel));
    if (target !== distDir && !target.startsWith(distDir + sep)) return c.notFound();
    const file = (await tryRead(target)) ?? (await tryRead(join(distDir, 'index.html')));
    if (!file) return c.notFound();
    return new Response(new Uint8Array(file.buf), {
      headers: {
        'content-type': MIME[file.ext] ?? 'application/octet-stream',
        // The session token rides in the document URL (?t=…); no-referrer keeps it
        // from leaking off-origin via the Referer header (SPEC §11.3).
        'referrer-policy': 'no-referrer',
      },
    });
  });
  return app;
}
