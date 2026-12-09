/** Translated text with React elements in it: tx('signin.legal', { terms: <button>…</button> }). */
import { Fragment, type ReactNode } from 'react';
import { t, type MessageKey } from './index';

export function tx(key: MessageKey, parts: Record<string, ReactNode>): ReactNode {
  const text = t(key);
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(/\{(\w+)\}/g)) {
    out.push(text.slice(last, m.index));
    out.push(<Fragment key={`${m[1]}-${m.index}`}>{m[1] in parts ? parts[m[1]] : m[0]}</Fragment>);
    last = (m.index ?? 0) + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}
