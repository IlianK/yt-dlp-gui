// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useRef } from 'react';
import { useYtDlpGui } from '../state/store';
import { derivePresetCards, missingBuiltinPresets } from '../state/derive';
import { s } from '../lib/css';

function RenameInput({ value, onChange, onCommit, onCancel }: { value: string; onChange: (v: string) => void; onCommit: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className="input"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onCommit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onCommit();
        if (e.key === 'Escape') onCancel();
      }}
      style={s('flex: 1; font-size: 15px; font-family: var(--font-heading); font-weight: 500; padding: 3px 8px;')}
    />
  );
}

export function PresetsScreen() {
  const st = useYtDlpGui();
  const presetCards = derivePresetCards(st);
  const missingBuiltins = missingBuiltinPresets(st);

  return (
    <div style={s('display: flex; flex-direction: column; gap: 20px;')}>
      <div style={s('display: flex; align-items: flex-end; gap: 16px;')}>
        <div style={s('flex: 1;')}>
          <h1 style={s('font-size: 34px; margin: 0 0 4px;')}>Presets</h1>
          <p className="text-muted" style={s('font-size: 13.5px; margin: 0;')}>
            Create or edit presets for commonly used configurations or use a default preset.
          </p>
        </div>
        {missingBuiltins.length > 0 && (
          <button
            className="btn btn-ghost"
            onClick={() => st.restoreBuiltinPresets()}
            title={`Brings back ${missingBuiltins.map((p) => p.label).join(', ')} with default settings`}
          >
            <i className="ph ph-arrow-counter-clockwise" style={s('font-size: 14px;')} />
            Restore built-in presets
          </button>
        )}
        {!st.addingPreset && (
          <button className="btn btn-primary" onClick={() => st.startAddPreset()}>
            <i className="ph ph-plus" style={s('font-size: 14px;')} />
            New preset
          </button>
        )}
      </div>

      {st.addingPreset && (
        <div className="card elev-sm" style={s('padding: 16px; gap: 12px; flex-direction: row; align-items: flex-end; flex-wrap: wrap;')}>
          <div className="field" style={s('width: 220px;')}>
            <label>Name</label>
            <input
              autoFocus
              className="input"
              value={st.newPresetName}
              onChange={(e) => st.setNewPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') st.addPreset();
              }}
              placeholder="Late-night gaming clips"
              style={s('font-size: 13px;')}
            />
          </div>
          <div className="field" style={s('width: 200px;')}>
            <label>Library rule</label>
            <select className="input" value={st.newPresetRuleKey} onChange={(e) => st.setNewPresetRuleKey(e.target.value)} style={s('font-size: 13px;')}>
              {st.rules.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field" style={s('width: 280px;')}>
            <label>Description</label>
            <input
              className="input"
              value={st.newPresetBody}
              onChange={(e) => st.setNewPresetBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') st.addPreset();
              }}
              placeholder="Optional — shown on the card"
              style={s('font-size: 13px;')}
            />
          </div>
          <button className="btn btn-primary" onClick={() => st.addPreset()} disabled={!st.newPresetName.trim()}>
            Create &amp; configure…
          </button>
          <button className="btn btn-ghost" onClick={() => st.cancelAddPreset()}>
            Cancel
          </button>
          <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 45%, transparent); flex-basis: 100%;')}>
            Creates the preset right away with default settings, then opens Advanced — set format/audio/subs/network there and use Save to preset to keep them.
          </span>
        </div>
      )}

      <div style={s('display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px;')}>
        {presetCards.map((p) => (
          <div key={p.key} className="card" style={s(`padding: 17px; gap: 11px; box-shadow: ${p.ring};`)}>
            <div style={s('display: flex; align-items: center; gap: 10px;')}>
              <i className={`ph ${p.icon}`} style={s('font-size: 20px; color: var(--color-accent); flex: none;')} />
              {p.renaming ? (
                <RenameInput value={p.renameValue} onChange={p.setRenameValue} onCommit={p.commitRename} onCancel={p.cancelRename} />
              ) : (
                <button
                  className="card-title"
                  onClick={p.startRename}
                  title="Click to rename"
                  style={s('flex: 1; text-align: left; background: transparent; border: 0; padding: 0; cursor: text; color: inherit; font: inherit;')}
                >
                  {p.label}
                </button>
              )}
              <span className={`tag ${p.tagClass}`}>{p.state}</span>
            </div>
            {p.editingBody ? (
              <RenameInput value={p.editBodyValue} onChange={p.setEditBodyValue} onCommit={p.commitEditBody} onCancel={p.cancelEditBody} />
            ) : (
              <button
                className="card-body"
                onClick={p.startEditBody}
                title="Click to edit the description"
                style={s('font-size: 13px; text-align: left; background: transparent; border: 0; padding: 0; cursor: text; color: inherit; font-family: inherit; display: block;')}
              >
                {p.body}
              </button>
            )}
            <div style={s('display: flex; flex-wrap: wrap; gap: 5px;')}>
              {p.flags.map((fl, i) => (
                <span key={i} style={s('font-family: ui-monospace, monospace; font-size: 11px; padding: 2px 7px; border-radius: 4px; background: color-mix(in srgb, #9184d9 14%, transparent); color: var(--color-accent-200);')}>
                  {fl}
                </span>
              ))}
              {p.moreFlags.length > 0 && (
                <span
                  title={p.moreFlags.join('\n')}
                  style={s('font-family: ui-monospace, monospace; font-size: 11px; padding: 2px 7px; border-radius: 4px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}
                >
                  +{p.moreFlags.length} more
                </span>
              )}
            </div>
            <div style={s('display: flex; gap: 6px; margin-top: 4px;')}>
              <button className="btn btn-primary" onClick={p.use} style={s('font-size: 13px;')}>
                Use
              </button>
              <button className="btn btn-secondary" onClick={p.edit} style={s('font-size: 13px;')}>
                Edit
              </button>
              <button className="btn btn-ghost" onClick={p.duplicate} style={s('font-size: 13px;')}>
                Duplicate
              </button>
              {p.resettable && (
                <button className="btn btn-ghost" onClick={p.reset} style={s('font-size: 13px;')} title="Reset back to yt-dlp-gui's own default for this preset">
                  <i className="ph ph-arrow-counter-clockwise" style={s('font-size: 13px;')} />
                  Reset
                </button>
              )}
              <button className="btn btn-ghost" onClick={() => void p.remove()} style={s('font-size: 13px; margin-left: auto; color: #b5afe8;')} title="Delete preset">
                <i className="ph ph-trash" style={s('font-size: 13px;')} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
