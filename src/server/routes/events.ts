/**
 * GET /api/events — Server-Sent Events. Emits a `hello` event on connect
 * (carrying watcher availability so the client can show "live updates off"),
 * then a `scan-changed` event per debounced watcher tick, plus keep-alive pings.
 * EventSource cannot set headers, so auth runs on the `?t=` query token
 * (auth.ts already accepts it).
 */
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { WatchBus } from '../watch.js';

export function eventsRoutes(bus: WatchBus): Hono {
  const app = new Hono();
  app.get('/events', (c) =>
    streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: 'hello', data: JSON.stringify({ watch: bus.available }) });
      // Writes can reject if the client vanished between a tick and the abort —
      // swallow it (the onAbort cleanup below tears the stream down) rather than
      // leak an unhandled rejection.
      const unsubscribe = bus.subscribe(() => {
        void stream.writeSSE({ event: 'scan-changed', data: '' }).catch(() => {});
      });
      const ping = setInterval(() => {
        void stream.writeSSE({ event: 'ping', data: '' }).catch(() => {});
      }, 25_000);
      await new Promise<void>((resolve) => {
        stream.onAbort(() => resolve());
      });
      clearInterval(ping);
      unsubscribe();
    }),
  );
  return app;
}
