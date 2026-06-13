/**
 * Typed API client. Reads the session token from `?t=` once and attaches it as
 * a header. Every response is safeParsed against the shared Zod schemas, so a
 * malformed response fails loud too (constraint #2). Same-origin `/api`.
 */
import type { ZodType } from 'zod';
import { SESSION_TOKEN_HEADER, SESSION_TOKEN_QUERY } from '../shared/constants.js';
import {
  HarnessScanSchema,
  FileDTOSchema,
  WriteOkResponseSchema,
  ItemCreateResultSchema,
  OkResultSchema,
  ProjectsDeleteResultSchema,
  TokensResultSchema,
  DiagnosticsResultSchema,
} from '../shared/schema.js';
import type {
  HarnessScan,
  FileDTO,
  Diagnostic,
  WriteOkResponse,
  FilePut,
  ItemCreate,
  ItemCreateResult,
  ProjectsDeleteResult,
  ToggleBody,
} from '../shared/types.js';

const token = new URLSearchParams(window.location.search).get(SESSION_TOKEN_QUERY) ?? '';

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.status = status;
    if (code !== undefined) this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, schema: ZodType<T>, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers[SESSION_TOKEN_HEADER] = token;
  if (init?.body) headers['content-type'] = 'application/json';

  const res = await fetch(path, { ...init, headers: { ...headers, ...(init?.headers as object) } });
  const data: unknown = await res.json().catch(() => null);

  if (!res.ok) {
    const env = data as { error?: { message?: string; code?: string; details?: unknown } } | null;
    throw new ApiError(
      res.status,
      env?.error?.message ?? res.statusText,
      env?.error?.code,
      env?.error?.details,
    );
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError(500, 'Malformed server response.', 'BAD_RESPONSE');
  return parsed.data;
}

export function getHarness(): Promise<HarnessScan> {
  return request('/api/harness', HarnessScanSchema);
}

export function getFile(path: string): Promise<FileDTO> {
  return request(`/api/file?path=${encodeURIComponent(path)}`, FileDTOSchema);
}

export function putFile(body: FilePut): Promise<WriteOkResponse> {
  return request('/api/file', WriteOkResponseSchema, { method: 'PUT', body: JSON.stringify(body) });
}

export function deleteFile(path: string): Promise<{ ok: true }> {
  return request(`/api/file?path=${encodeURIComponent(path)}`, OkResultSchema, {
    method: 'DELETE',
  });
}

export function revertFile(path: string): Promise<FileDTO> {
  return request('/api/revert', FileDTOSchema, { method: 'POST', body: JSON.stringify({ path }) });
}

/** Open the OS file manager at a path (the editor's 📂 button). */
export function revealPath(path: string): Promise<{ ok: true }> {
  return request('/api/reveal', OkResultSchema, { method: 'POST', body: JSON.stringify({ path }) });
}

export function createItem(body: ItemCreate): Promise<ItemCreateResult> {
  return request('/api/items', ItemCreateResultSchema, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function toggleItem(body: ToggleBody): Promise<{ ok: true }> {
  return request('/api/toggle', OkResultSchema, { method: 'POST', body: JSON.stringify(body) });
}

/** Forget projects from ~/.claude.json's known-projects list (disk untouched). */
export function deleteProjects(paths: string[]): Promise<ProjectsDeleteResult> {
  return request('/api/projects', ProjectsDeleteResultSchema, {
    method: 'DELETE',
    body: JSON.stringify({ paths }),
  });
}

export function countTokens(text: string): Promise<{ tokens: number }> {
  return request('/api/tokens', TokensResultSchema, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function getDiagnostics(): Promise<Diagnostic[]> {
  return request('/api/diagnostics', DiagnosticsResultSchema);
}

/** EventSource cannot set headers — the SSE endpoint authenticates via `?t=`. */
export function eventsUrl(): string {
  return token ? `/api/events?${SESSION_TOKEN_QUERY}=${encodeURIComponent(token)}` : '/api/events';
}
