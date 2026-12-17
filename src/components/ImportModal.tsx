// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useRef } from 'react';
import { useYtDlpGui } from '../state/store';
import { s, OVERLAY_INSET } from '../lib/css';
import { isPlaylistUrl, stripPlaylistParams } from '@shared/url';
import type { BatchStartMode } from '@shared/ipc';

export function ImportModal() {
  const st = useYtDlpGui();
  const fileInput = useRef<HTMLInputElement>(null);
  const lines = st.batchText.split('\n').map((l) => l.trim()).filter((l) => l && l[0] !== '#');
  const playlistLines = lines.filter((l) => isPlaylistUrl(l));
  const presetLabel = st.presets.find((p) => p.key === st.batchPresetKey)?.label ?? '';

  const loadFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      st.setBatchText(st.batchText.trim() ? st.batchText + '\n' + text : text);
    };
    reader.readAsText(file);
  };

  const removePlaylistLinks = () => {
    const kept = st.batchText.split('\n').filter((raw) => {
      const l = raw.trim();
      return !l || l[0] === '#' || !isPlaylistUrl(l);
    });
    st.setBatchText(kept.join('\n'));
  };

  // For videos pasted with a list= param (e.g. from a Mix): keep the line, drop the playlist part.
  const stripPlaylistLinks = () => {
    const stripped = st.batchText.split('\n').map((raw) => {
      const l = raw.trim();
      if (!l || l[0] === '#' || !isPlaylistUrl(l)) return raw;
      return stripPlaylistParams(l);
    });
    st.setBatchText(stripped.join('\n'));
  };

  return (
    // Flex, not grid, centering so max-height: 100% resolves against the window and the
    // buttons stay reachable however short the window or tall the textarea.
    <div style={s(`position: absolute; ${OVERLAY_INSET}; display: flex; align-items: center; justify-content: center; padding: 30px; background: color-mix(in srgb, #292b31 62%, transparent); z-index: 20;`)}>
      <div style={s('width: 620px; max-height: 100%; display: flex; flex-direction: column; gap: 14px; padding: 18px; border-radius: var(--radius-lg); background: var(--color-surface); box-shadow: var(--shadow-lg); overflow: hidden;')}>
        <div style={s('flex: none; display: flex; align-items: flex-start; gap: 12px;')}>
          <div style={s('flex: 1;')}>
            <div style={s('font-family: var(--font-heading); font-weight: 500; font-size: 19px;')}>Import a list</div>
            <div style={s('font-size: 12.5px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
              Paste links, one per line, or drop a .txt file of them. Lines starting with # are ignored, exactly as yt-dlp does. Each link becomes its own
              job in the queue.
            </div>
          </div>
          <button className="btn btn-icon btn-secondary" onClick={() => st.closeImport()} style={s('border-color: transparent;')}>
            <i className="ph ph-x" style={s('font-size: 15px;')} />
          </button>
        </div>

        <div style={s('flex: 1 1 auto; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 14px;')}>
          <div
            style={s('flex: none; border: 1px dashed var(--color-divider); border-radius: var(--radius-md); padding: 14px; display: flex; align-items: center; gap: 11px;')}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file) loadFile(file);
            }}
          >
            <i className="ph ph-file-arrow-up" style={s('font-size: 20px; color: var(--color-accent);')} />
            <span style={s('flex: 1; font-size: 13px; color: color-mix(in srgb, var(--color-text) 65%, transparent);')}>Drop urls.txt here</span>
            <button className="btn btn-secondary" style={s('font-size: 12.5px;')} onClick={() => fileInput.current?.click()}>
              Choose file…
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".txt"
              style={s('display: none;')}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) loadFile(file);
                e.target.value = '';
              }}
            />
          </div>

          <textarea
            className="input"
            value={st.batchText}
            onChange={(e) => st.setBatchText(e.target.value)}
            style={s('flex: none; min-height: 150px; font-family: ui-monospace, monospace; font-size: 12.5px; line-height: 1.7;')}
          />

          <div style={s('flex: none; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;')}>
            <span className="tag tag-accent">{lines.length} links found</span>
          </div>

          {playlistLines.length > 0 && (
            <div className="card" style={s('flex: none; border: 1px solid color-mix(in srgb, #9184d9 45%, transparent); padding: 11px 13px; gap: 4px;')}>
              <div style={s('display: flex; align-items: center; gap: 8px; font-family: var(--font-heading); font-weight: 500; font-size: 12.5px;')}>
                <i className="ph ph-warning" style={s('color: var(--color-accent-300); font-size: 15px;')} />
                {playlistLines.length} of {lines.length} link{lines.length === 1 ? '' : 's'} {playlistLines.length === 1 ? 'looks' : 'look'} like a full playlist or channel
              </div>
              <div style={s('display: flex; align-items: center; gap: 10px;')}>
                <div className="text-muted" style={s('font-size: 12px; flex: 1;')}>
                  Each of those queues every video it contains, not just one — that can mean hundreds of downloads from a single line. If
                  you meant to grab just the one video (a link picked up a list= along the way), strip it instead of removing the line.
                </div>
                <button className="btn btn-ghost" style={s('font-size: 11.5px; padding-inline: 8px; white-space: nowrap;')} onClick={stripPlaylistLinks}>
                  Strip to single video
                </button>
                <button className="btn btn-ghost" style={s('font-size: 11.5px; padding-inline: 8px; white-space: nowrap; color: #b5afe8;')} onClick={removePlaylistLinks}>
                  Remove {playlistLines.length}
                </button>
              </div>
            </div>
          )}

          <div style={s('flex: none; display: flex; align-items: center; gap: 12px;')}>
            <div className="field" style={s('flex: 1;')}>
              <label>Apply preset</label>
              <select className="input" value={presetLabel} onChange={(e) => st.setBatchPreset(e.target.value)} style={s('font-size: 13px;')}>
                {st.presets.map((p) => (
                  <option key={p.key} value={p.label}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={s('flex: 1;')}>
              <label>Start</label>
              <select className="input" value={st.batchStart} onChange={(e) => st.setBatchStart(e.target.value as BatchStartMode)} style={s('font-size: 13px;')}>
                <option value="Right away">Right away</option>
                <option value="Paused — I'll start it">Paused — I'll start it</option>
                <option value="Overnight (00:00–07:00)">Overnight (00:00–07:00)</option>
              </select>
            </div>
          </div>
          {st.batchStart === 'Overnight (00:00–07:00)' && (
            <div style={s('flex: none; font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
              They wait, paused, and start on their own between 00:00 and 07:00 — yt-dlp-gui has to be open then.
            </div>
          )}
        </div>

        <div style={s('flex: none; display: flex; justify-content: flex-end; gap: 8px;')}>
          <button className="btn btn-secondary" onClick={() => st.closeImport()}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => st.submitImportBatch()} disabled={!lines.length}>
            <i className="ph ph-arrow-down-bold" style={s('font-size: 14px;')} />
            Add {lines.length} to queue
          </button>
        </div>
      </div>
    </div>
  );
}
