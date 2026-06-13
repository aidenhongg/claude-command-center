/**
 * The `+` popover on a creatable section header: one name input →
 * POST /api/items → the App opens the editor on the created file.
 * Server-rejected names (409/422) show the server message inline.
 */
import { useState } from 'react';
import type { Module } from '../../shared/types.js';
import type { CreateTarget } from '../lib/group.js';
import { createItem, ApiError } from '../api.js';

interface Props {
  module: Module;
  target: CreateTarget;
  onCreated: (path: string) => void;
}

export function AddItem({ module, target, onCreated }: Props) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { path } = await createItem({ module, target, name: name.trim() });
      setOpen(false);
      setName('');
      onCreated(path);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="btn small" title="Add" onClick={() => setOpen(true)}>
        +
      </button>
    );
  }
  return (
    <span className="addpop" onClick={(e) => e.stopPropagation()}>
      <input
        autoFocus
        placeholder="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void submit();
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      <button className="btn small" disabled={busy || !name.trim()} onClick={() => void submit()}>
        Create
      </button>
      <button
        className="btn small"
        onClick={() => {
          setOpen(false);
          setError(null);
        }}
      >
        Cancel
      </button>
      {error && <span className="addpop-error">{error}</span>}
    </span>
  );
}
