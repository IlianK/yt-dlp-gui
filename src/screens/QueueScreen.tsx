// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from 'react';
import { useYtDlpGui } from '../state/store';
import { deriveQueueRows, deriveQueueSummary, deriveBehaviourRows } from '../state/derive';
import { s } from '../lib/css';
import { Hoverable } from '../lib/hover';

export function QueueScreen() {
  const st = useYtDlpGui();
  const rows = deriveQueueRows(st);
  const summary = deriveQueueSummary(st);
  const behaviourRows = deriveBehaviourRows(st);
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <div style={s('display: flex; flex-direction: column; gap: 20px;')}>
      <div style={s('display: flex; align-items: flex-end; gap: 16px;')}>
        <div style={s('flex: 1;')}>
          <h1 style={s('font-size: 34px; margin: 0 0 4px;')}>Queue</h1>
          <p className="text-muted" style={s('font-size: 13.5px; margin: 0;')}>{summary}</p>
        </div>
        <button className="btn btn-secondary" onClick={() => st.togglePauseAll()}>
          <i className={`ph ${st.paused ? 'ph-play' : 'ph-pause'}`} style={s('font-size: 15px;')} />
          {st.paused ? 'Resume all' : 'Pause all'}
        </button>
        <button className="btn btn-secondary" onClick={() => st.clearFinished()}>
          <i className="ph ph-broom" style={s('font-size: 15px;')} />
          Clear finished
        </button>
      </div>

      <div style={s('display: flex; gap: 8px; flex-wrap: wrap;')}>
        {behaviourRows.map((b) => (
          <Hoverable
            key={b.key}
            as="button"
            onClick={b.toggle}
            title={b.desc}
            style={s(`display: flex; align-items: center; gap: 7px; padding: 6px 12px; cursor: pointer; border-radius: var(--radius-md); font-family: var(--font-heading); font-weight: 500; font-size: 12.5px; background: transparent; border: 1px solid ${b.border}; color: var(--color-text);`)}
            hoverStyle={s('border: 1px solid #796cbf')}
          >
            <i className={`ph ${b.mark}`} style={{ fontSize: '15px', color: b.fg }} />
            {b.label}
          </Hoverable>
        ))}
      </div>

      {rows.length === 0 && (
        <div style={s('border: 1px dashed var(--color-divider); border-radius: var(--radius-md); padding: 34px; text-align: center; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
          Nothing queued yet — paste a link on the Download screen.
        </div>
      )}

      <div style={s('display: flex; flex-direction: column; gap: 10px;')}>
        {rows.map((q) => (
          <div
            key={q.id}
            className="card"
            onDragOver={q.dragOver}
            onDrop={q.drop}
            style={s(`padding: 13px 15px; gap: 10px; box-shadow: ${q.ring}; opacity: ${q.dragging ? 0.5 : 1};`)}
          >
            <div style={s('display: flex; align-items: center; gap: 13px;')}>
              {/* Only the grip starts a drag; a draggable card would block text selection
                  in the log below. */}
              <i
                className="ph ph-dots-six-vertical"
                draggable
                onDragStart={(e) => {
                  const card = e.currentTarget.closest('.card');
                  if (card) e.dataTransfer.setDragImage(card, 20, 20);
                  q.dragStart();
                }}
                onDragEnd={q.dragEnd}
                style={s('font-size: 16px; flex: none; color: color-mix(in srgb, var(--color-text) 35%, transparent); cursor: grab;')}
                title="Drag to reorder"
              />
              <div style={s('width: 76px; height: 46px; flex: none; border-radius: var(--radius-sm); background: linear-gradient(135deg, #2b2741, #1b1d2c); display: grid; place-items: center;')}>
                <i className={`ph ${q.icon}`} style={s('font-size: 18px; color: var(--color-accent-600);')} />
              </div>
              <div style={s('flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px;')}>
                <div style={s('font-size: 14.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>{q.title}</div>
                <div style={s('font-family: ui-monospace, monospace; font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 45%, transparent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>
                  {q.dest}
                </div>
              </div>
              <div style={s('text-align: right; display: flex; flex-direction: column; gap: 2px; min-width: 132px;')}>
                <div style={{ fontSize: '13px', color: q.statusFg }}>{q.statusText}</div>
                <div style={s('font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 45%, transparent);')}>{q.sub}</div>
              </div>
              <div style={s('display: flex; gap: 4px;')}>
                {q.hasLog && (
                  <button
                    className="btn btn-icon btn-secondary"
                    onClick={() => setExpanded(expanded === q.id ? null : q.id)}
                    style={s(`width: 32px; height: 32px; border-color: transparent; ${expanded === q.id ? 'color: var(--color-accent-300);' : ''}`)}
                    title="View log"
                  >
                    <i className="ph ph-terminal-window" style={s('font-size: 15px;')} />
                  </button>
                )}
                <button className="btn btn-icon btn-secondary" onClick={q.toggle} style={s('width: 32px; height: 32px; border-color: transparent;')}>
                  <i className={`ph ${q.actionIcon}`} style={s('font-size: 15px;')} />
                </button>
                <button className="btn btn-icon btn-secondary" onClick={q.remove} style={s('width: 32px; height: 32px; border-color: transparent;')}>
                  <i className="ph ph-x" style={s('font-size: 14px;')} />
                </button>
              </div>
            </div>
            <div style={s('height: 4px; border-radius: 3px; background: color-mix(in srgb, #e9e9ed 9%, transparent); overflow: hidden;')}>
              <div style={{ height: '100%', borderRadius: '3px', width: q.barW, background: q.barBg }} />
            </div>
            <div style={s('display: flex; gap: 14px; font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 45%, transparent);')}>
              <span>{q.stage}</span>
              <span>{q.fragments}</span>
              <span style={s('margin-left: auto;')}>{q.preset}</span>
            </div>
            {expanded === q.id && (
              <div style={s('display: flex; flex-direction: column; gap: 6px;')}>
                <div style={s('display: flex; align-items: center; gap: 8px;')}>
                  <h6 style={s('margin: 0; flex: 1;')}>yt-dlp / ffmpeg output</h6>
                  <button className="btn btn-ghost" style={s('font-size: 11.5px;')} onClick={() => st.copyCommand(q.logText)}>
                    <i className="ph ph-copy" style={s('font-size: 12px;')} />
                    Copy log
                  </button>
                </div>
                <pre
                  style={s(
                    'margin: 0; max-height: 260px; overflow: auto; padding: 10px 12px; border-radius: var(--radius-md); background: #14161f; font-family: ui-monospace, monospace; font-size: 11px; line-height: 1.6; color: var(--color-neutral-300); white-space: pre-wrap; word-break: break-all;',
                  )}
                >
                  {q.logText}
                </pre>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
