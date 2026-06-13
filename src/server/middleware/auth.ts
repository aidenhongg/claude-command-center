/**
 * Anti-CSRF / local-origin gate for /api/* (SPEC §11.3). Requires a loopback
 * Host (and, when present, a loopback Origin) plus the session token (header or
 * ?t=), compared in constant time. In dev mode the token is skipped (Vite serves
 * the SPA cross-port and proxies /api); loopback is still enforced and the server
 * only ever binds 127.0.0.1.
 */
import type { Context, Next } from 'hono';
import { AppError } from '../../shared/errors.js';
import { SESSION_TOKEN_HEADER, SESSION_TOKEN_QUERY } from '../../shared/constants.js';
import { tokensMatch } from '../security/token.js';
import type { ServerContext } from '../context.js';

function isLoopbackHost(host: string | undefined): boolean {
  if (!host) return false;
  const h = (
    host.startsWith('[') ? host.slice(1, host.indexOf(']')) : (host.split(':')[0] ?? '')
  ).toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

export function auth(ctx: ServerContext) {
  return async (c: Context, next: Next): Promise<void> => {
    if (!isLoopbackHost(c.req.header('host'))) {
      throw new AppError('FORBIDDEN', 403, 'Non-loopback host rejected.');
    }
    const origin = c.req.header('origin');
    if (origin) {
      try {
        if (!isLoopbackHost(new URL(origin).host)) {
          throw new AppError('FORBIDDEN', 403, 'Non-loopback origin rejected.');
        }
      } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError('FORBIDDEN', 403, 'Invalid origin.');
      }
    }
    if (!ctx.devMode) {
      const token =
        c.req.header(SESSION_TOKEN_HEADER) ??
        new URL(c.req.url).searchParams.get(SESSION_TOKEN_QUERY) ??
        '';
      if (!token || !tokensMatch(token, ctx.token)) {
        throw new AppError('UNAUTHORIZED', 403, 'Missing or invalid session token.');
      }
    }
    await next();
  };
}
