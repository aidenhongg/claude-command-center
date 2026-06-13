/**
 * Loads GET /api/harness on mount and re-loads on debounced `scan-changed`
 * server-sent events (the server watches every scanned root). The SSE `hello`
 * event carries watcher availability — when the watcher is off (--no-watch or
 * chokidar failure) `liveOff` drives a muted top-bar note. Saves/reverts also
 * call `refresh()` explicitly (belt and braces — they trip the watcher too).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HarnessScan } from '../../shared/types.js';
import { getHarness, eventsUrl, ApiError } from '../api.js';

export interface UseHarness {
  scan: HarnessScan | null;
  loading: boolean;
  error: string | null;
  liveOff: boolean;
  refresh: () => void;
  clearError: () => void;
}

export function useHarness(): UseHarness {
  const [scan, setScan] = useState<HarnessScan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [liveOff, setLiveOff] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    getHarness()
      .then(setScan)
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, []);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const source = new EventSource(eventsUrl());
    let timer: number | undefined;
    source.addEventListener('hello', (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data as string) as { watch?: boolean };
        if (!data.watch) {
          setLiveOff(true);
          source.close();
        }
      } catch {
        /* malformed hello — keep listening */
      }
    });
    source.addEventListener('scan-changed', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => loadRef.current(), 300);
    });
    source.onerror = () => {
      // EventSource auto-reconnects on transient drops (readyState → CONNECTING);
      // only a permanently CLOSED stream is worth surfacing — otherwise the UI
      // looks live while silently frozen (SPEC §9.6). Same muted note as --no-watch.
      if (source.readyState === EventSource.CLOSED) setLiveOff(true);
    };
    return () => {
      window.clearTimeout(timer);
      source.close();
    };
  }, []);

  return {
    scan,
    loading,
    error,
    liveOff,
    refresh: load,
    clearError: () => setError(null),
  };
}
