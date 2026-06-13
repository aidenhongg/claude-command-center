/**
 * Thin CodeMirror 6 host. Created once per mount (uncontrolled thereafter — CM
 * owns the doc); the parent forces a fresh document by changing the React `key`
 * when a different file opens or after a revert. `onChange` is read through a ref
 * so the latest callback is always used without recreating the editor. CM6 is
 * framework-agnostic, so it never blocks a future framework swap (IMPLEMENT §12.3).
 */
import { useEffect, useRef } from 'react';
import { EditorView } from '@codemirror/view';
import { EditorState, type Extension } from '@codemirror/state';
import { basicSetup } from 'codemirror';

interface Props {
  value: string;
  language: Extension | null;
  readOnly: boolean;
  onChange?: (value: string) => void;
}

export function CodeMirror({ value, language, readOnly, onChange }: Props) {
  const host = useRef<HTMLDivElement | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!host.current) return;
    const listener = EditorView.updateListener.of((u) => {
      if (u.docChanged) onChangeRef.current?.(u.state.doc.toString());
    });
    const extensions: Extension[] = [
      basicSetup,
      listener,
      EditorView.editable.of(!readOnly),
      EditorState.readOnly.of(readOnly),
      EditorView.lineWrapping,
    ];
    if (language) extensions.push(language);
    const view = new EditorView({
      state: EditorState.create({ doc: value, extensions }),
      parent: host.current,
    });
    return () => view.destroy();
    // Mount-once: value/language/readOnly are captured; parent remounts via `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={host} style={{ height: '100%' }} />;
}
