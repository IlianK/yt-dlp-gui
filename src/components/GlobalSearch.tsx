// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useRef, useState } from 'react';
import { useYtDlpGui } from '../state/store';
import { deriveGlobalSearchResults } from '../state/derive';
import { s, OVERLAY_INSET } from '../lib/css';
import { Hoverable } from '../lib/hover';

const CATEGORY_FG: Record<string, string> = {
  Queue: '#d2cefd',
  History: '#9397ab',
  Archive: 'var(--color-accent-300)',
};

export function GlobalSearch() {
  const st = useYtDlpGui();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (st.globalSearchOpen) {
      setQuery('');
      // Opens the same tick the overlay mounts — focus has to wait one
      // frame for the input to actually exist in the DOM.
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [st.globalSearchOpen]);

  if (!st.globalSearchOpen) return null;
  const results = deriveGlobalSearchResults(st, query);

  return (
    <div
      style={s(`position: absolute; ${OVERLAY_INSET}; display: flex; justify-content: center; padding: 48px 30px 30px; background: color-mix(in srgb, #292b31 62%, transparent); z-index: 40;`)}
      onClick={() => st.closeGlobalSearch()}
    >
      <div
        style={s('width: min(560px, 100%); height: fit-content; max-height: 100%; display: flex; flex-direction: column; border-radius: var(--radius-lg); background: var(--color-surface); box-shadow: var(--shadow-lg); overflow: hidden;')}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={s('display: flex; align-items: center; gap: 10px; padding: 14px 16px; box-shadow: inset 0 -1px 0 var(--color-divider);')}>
          <i className="ph ph-magnifying-glass" style={s('font-size: 17px; color: var(--color-accent);')} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search queue, history, archive…"
            style={s('flex: 1; border: 0; background: transparent; outline: none; font-size: 15px; color: var(--color-text);')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0]) results[0].go();
            }}
          />
          <span style={s('font-family: ui-monospace, monospace; font-size: 11px; color: color-mix(in srgb, var(--color-text) 40%, transparent); border: 1px solid var(--color-divider); border-radius: 4px; padding: 2px 6px;')}>
            Esc
          </span>
        </div>
        <div style={s('overflow: auto; max-height: 420px;')}>
          {query.trim() === '' ? (
            <div style={s('padding: 30px; text-align: center; font-size: 13px; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>
              Start typing to search what's running, what you've downloaded, and what's in the archive.
            </div>
          ) : results.length === 0 ? (
            <div style={s('padding: 30px; text-align: center; font-size: 13px; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>No matches.</div>
          ) : (
            results.map((r, i) => (
              <Hoverable
                key={i}
                as="button"
                onClick={r.go}
                style={s('display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 16px; border: 0; background: transparent; cursor: pointer; text-align: left; color: inherit;')}
                hoverStyle={s('background: color-mix(in srgb, #e9e9ed 5%, transparent)')}
              >
                <i className={`ph ${r.icon}`} style={s('font-size: 16px; color: var(--color-neutral-500); flex: none;')} />
                <div style={s('flex: 1; min-width: 0;')}>
                  <div style={s('font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>{r.title}</div>
                  <div style={s('font-family: ui-monospace, monospace; font-size: 11px; color: color-mix(in srgb, var(--color-text) 45%, transparent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>
                    {r.subtitle}
                  </div>
                </div>
                <span className="tag tag-neutral" style={{ color: CATEGORY_FG[r.category], flex: 'none' }}>
                  {r.category}
                </span>
              </Hoverable>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
