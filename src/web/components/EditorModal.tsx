/**
 * The popup notepad (SPEC §8). Opens by PATH — item-backed selections also pass
 * their HarnessItem for badges/meta; tab-header ⚙/✓ selections pass a bare
 * path + title. Loads the raw file (a missing allowlisted file opens blank;
 * Save creates it), shows a metadata header, a CodeMirror editor, and a live
 * (debounced) server-side token count. Save handles 409 stale (reload/
 * overwrite) and 422 invalid JSON (save anyway); Revert restores the latest
 * backup. Read-only items open with the editor disabled and a reason shown.
 */
import { useEffect, useState } from 'react';
import type { FileDTO, HarnessItem } from '../../shared/types.js';
import { getFile, putFile, revertFile, revealPath, countTokens, ApiError } from '../api.js';
import { CodeMirror } from './editor/CodeMirror.js';
import { languageForPath } from './editor/languages.js';
import { ScopeBadge } from './ScopeBadge.js';
import { AuthorshipBadge } from './AuthorshipBadge.js';
import { formatTokens, MODULE_LABELS, shortPath } from '../lib/format.js';

interface Props {
  path: string;
  title: string;
  /** Present for item-backed selections; drives badges and skill token rows. */
  item?: HarnessItem;
  onClose: () => void;
  onSaved: () => void;
}

type Conflict =
  | { kind: 'stale'; currentMtime: number }
  | { kind: 'invalid'; message: string }
  | null;

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function EditorModal({ path, title, item, onClose, onSaved }: Props) {
  const [dto, setDto] = useState<FileDTO | null>(null);
  const [content, setContent] = useState('');
  const [tokens, setTokens] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Conflict>(null);
  const [busy, setBusy] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let active = true;
    setDto(null);
    setError(null);
    setConflict(null);
    setTokens(null); // don't flash the previous file's token count while loading
    setContent('');
    getFile(path)
      .then((d) => {
        if (!active) return;
        setDto(d);
        setContent(d.content);
        setTokens(d.tokens);
        setNonce((n) => n + 1);
      })
      .catch((e: unknown) => active && setError(errMessage(e)));
    return () => {
      active = false;
    };
  }, [path]);

  useEffect(() => {
    if (!dto) return;
    const handle = setTimeout(() => {
      countTokens(content)
        .then((r) => setTokens(r.tokens))
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(handle);
  }, [content, dto]);

  async function save(expectedMtime: number, allowInvalid: boolean) {
    if (!dto) return;
    setBusy(true);
    setError(null);
    setConflict(null);
    try {
      const res = await putFile({
        path: dto.path,
        content,
        expectedMtime,
        ...(allowInvalid ? { allowInvalid: true } : {}),
      });
      setDto({ ...dto, mtime: res.mtime, tokens: res.tokens });
      setTokens(res.tokens);
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        const cm = (e.details as { currentMtime?: number } | undefined)?.currentMtime;
        setConflict({ kind: 'stale', currentMtime: typeof cm === 'number' ? cm : dto.mtime });
      } else if (e instanceof ApiError && e.status === 422) {
        setConflict({ kind: 'invalid', message: e.message });
      } else {
        setError(errMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    setConflict(null);
    try {
      const d = await getFile(path);
      setDto(d);
      setContent(d.content);
      setTokens(d.tokens);
      setNonce((n) => n + 1);
    } catch (e) {
      setError(errMessage(e));
    }
  }

  async function reveal() {
    setError(null);
    try {
      await revealPath(path);
    } catch (e) {
      setError(errMessage(e));
    }
  }

  async function doRevert() {
    if (!dto) return;
    setBusy(true);
    setError(null);
    setConflict(null);
    try {
      const d = await revertFile(dto.path);
      setDto(d);
      setContent(d.content);
      setTokens(d.tokens);
      setNonce((n) => n + 1);
      onSaved();
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const editable = dto?.editable ?? false;

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <strong>{title}</strong>
          {item && <AuthorshipBadge authorship={item.authorship} />}
          {item?.scope && <ScopeBadge scope={item.scope} />}
          <span className="grow" />
          <span className="tokens">{formatTokens(tokens)} tok</span>
          <button
            className="btn"
            title="Show in file manager"
            aria-label="Show in file manager"
            onClick={() => void reveal()}
          >
            📂
          </button>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="meta">
          {item && <span>{MODULE_LABELS[item.module]}</span>}
          <code title={path}>{shortPath(path)}</code>
          {item?.descriptionTokens != null && (
            <span>
              desc {formatTokens(item.descriptionTokens)} / body{' '}
              {formatTokens(item.bodyTokens ?? 0)}
            </span>
          )}
          {dto?.missing && <span>File does not exist yet — Save will create it.</span>}
          {!editable && dto?.reason && <span className="ro-reason">🔒 {dto.reason}</span>}
        </div>

        {error && <div className="notice error">{error}</div>}
        {conflict?.kind === 'stale' && (
          <div className="notice warn">
            File changed on disk.{' '}
            <button className="btn" onClick={reload}>
              Reload
            </button>{' '}
            <button className="btn" onClick={() => save(conflict.currentMtime, false)}>
              Overwrite
            </button>
          </div>
        )}
        {conflict?.kind === 'invalid' && (
          <div className="notice warn">
            {conflict.message}{' '}
            <button className="btn" onClick={() => dto && save(dto.mtime, true)}>
              Save anyway
            </button>
          </div>
        )}

        <div className="editor">
          {dto ? (
            <CodeMirror
              key={`${path}:${nonce}`}
              value={content}
              language={languageForPath(dto.path)}
              readOnly={!editable}
              onChange={setContent}
            />
          ) : (
            <p className="notice">Loading…</p>
          )}
        </div>

        <footer>
          <span className="grow" />
          {editable && (
            <button className="btn" disabled={busy} onClick={doRevert}>
              Revert
            </button>
          )}
          {editable && (
            <button
              className="btn primary"
              disabled={busy || !dto}
              onClick={() => dto && save(dto.mtime, false)}
            >
              Save
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
