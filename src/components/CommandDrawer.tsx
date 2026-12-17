// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useState } from 'react';
import { useYtDlpGui } from '../state/store';
import { deriveCommand } from '../state/derive';
import { s, SIDEBAR_WIDTH } from '../lib/css';
import { Hoverable } from '../lib/hover';

export function CommandDrawer() {
  const st = useYtDlpGui();
  const { cmdLine, cmdCount, segments, notes } = deriveCommand(st);
  const drawerH = st.cmdOpen ? '300px' : '44px';
  const drawerIcon = st.cmdOpen ? 'ph-caret-down' : 'ph-caret-up';

  const [editing, setEditing] = useState(false);
  const [editedText, setEditedText] = useState(cmdLine);

  // The scratch buffer follows the live command until the user starts editing it.
  useEffect(() => {
    if (!editing) setEditedText(cmdLine);
  }, [cmdLine, editing]);

  const activeText = editing ? editedText : cmdLine;

  return (
    <div style={s(`position: absolute; left: ${SIDEBAR_WIDTH}px; right: 0; bottom: 0; background: #14161f; box-shadow: inset 0 1px 0 var(--color-divider), 0 -12px 30px rgba(0,0,0,.35); display: flex; flex-direction: column; max-height: 70%; height: ${drawerH};`)}>
      <Hoverable
        as="button"
        onClick={() => st.toggleCmd()}
        style={s('height: 44px; flex: none; display: flex; align-items: center; gap: 11px; padding: 0 16px; border: 0; background: transparent; cursor: pointer; color: var(--color-text); text-align: left;')}
        hoverStyle={s('background: color-mix(in srgb, #e9e9ed 4%, transparent)')}
      >
        <i className={`ph ${drawerIcon}`} style={s('font-size: 15px; color: var(--color-accent);')} />
        <span style={s('font-family: var(--font-heading); font-weight: 500; font-size: 12px; letter-spacing: 0.06em; text-transform: uppercase; color: color-mix(in srgb, #e9e9ed 60%, transparent);')}>
          Command
        </span>
        <span style={s('flex: 1; min-width: 0; font-family: ui-monospace, monospace; font-size: 12px; color: var(--color-neutral-400); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>
          {cmdLine}
        </span>
        <span className="tag tag-neutral">{cmdCount}</span>
      </Hoverable>

      {st.cmdOpen && (
        <div style={s('flex: 1; min-height: 0; display: grid; grid-template-columns: 1.15fr 1fr; gap: 0; box-shadow: inset 0 1px 0 var(--color-divider);')}>
          <div style={s('padding: 16px; overflow: auto; box-shadow: inset -1px 0 0 var(--color-divider); display: flex; flex-direction: column; gap: 12px;')}>
            {editing ? (
              <>
                <textarea
                  className="input"
                  value={editedText}
                  onChange={(e) => setEditedText(e.target.value)}
                  spellCheck={false}
                  style={s('min-height: 90px; font-family: ui-monospace, monospace; font-size: 12.5px; line-height: 1.7;')}
                />
                <div style={s('font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 45%, transparent);')}>
                  A scratch copy — edits here don't change yt-dlp-gui's settings. Copy it to run in a terminal, or hit Done to go back to the live command.
                </div>
              </>
            ) : (
              <div style={s('font-family: ui-monospace, monospace; font-size: 12.5px; line-height: 2; word-break: break-all;')}>
                {segments.map((seg, i) => (
                  <span key={i} style={{ color: seg.color, padding: '1px 0' }}>
                    {seg.text}{' '}
                  </span>
                ))}
              </div>
            )}
            <div style={s('display: flex; gap: 7px;')}>
              <button className="btn btn-primary" style={s('font-size: 12.5px;')} onClick={() => st.copyCommand(activeText)}>
                <i className="ph ph-copy" style={s('font-size: 14px;')} />
                Copy
              </button>
              <button
                className="btn btn-ghost"
                style={s('font-size: 12.5px;')}
                onClick={() => {
                  if (!editing) setEditedText(cmdLine);
                  setEditing(!editing);
                }}
              >
                {editing ? 'Done' : 'Edit as text'}
              </button>
            </div>
          </div>
          <div style={s('padding: 16px; overflow: auto; display: flex; flex-direction: column; gap: 9px;')}>
            <h6 style={s('margin: 0; color: color-mix(in srgb, #e9e9ed 55%, transparent);')}>What each part does</h6>
            {notes.map((n, i) => (
              <div key={i} style={s('display: flex; gap: 10px; align-items: baseline;')}>
                <span style={s('font-family: ui-monospace, monospace; font-size: 11.5px; color: var(--color-accent-300); flex: none; min-width: 128px;')}>{n.flag}</span>
                <span style={s('font-size: 12.5px; color: color-mix(in srgb, #e9e9ed 72%, transparent);')}>{n.note}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
