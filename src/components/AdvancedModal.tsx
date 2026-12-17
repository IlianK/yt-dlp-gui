// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useYtDlpGui } from '../state/store';
import { deriveAdvFields, deriveAdvTabs } from '../state/derive';
import { s, OVERLAY_INSET } from '../lib/css';
import { Hoverable } from '../lib/hover';

export function AdvancedModal() {
  const st = useYtDlpGui();
  const tabs = deriveAdvTabs(st);
  const fields = deriveAdvFields(st);
  const presetLabel = st.presets.find((p) => p.key === st.draft.presetKey)?.label;

  return (
    <div style={s(`position: absolute; ${OVERLAY_INSET}; display: grid; place-items: center; padding: 30px; background: color-mix(in srgb, #292b31 62%, transparent); z-index: 20;`)}>
      {/* A set height keeps the dialog the same size on every tab; min(…, 100%) stops it
          overflowing a short window. */}
      <div style={s('width: 780px; height: min(620px, 100%); display: flex; flex-direction: column; border-radius: var(--radius-lg); background: var(--color-surface); box-shadow: var(--shadow-lg); overflow: hidden;')}>
        <div style={s('display: flex; align-items: center; gap: 12px; padding: 15px 18px 0;')}>
          <div style={s('flex: 1;')}>
            <div style={s('font-family: var(--font-heading); font-weight: 500; font-size: 19px;')}>Advanced</div>
            <div style={s('font-size: 12.5px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
              Changes show up in the command below.
            </div>
          </div>
          <button className="btn btn-icon btn-secondary" onClick={() => st.cancelAdv()} style={s('border-color: transparent;')}>
            <i className="ph ph-x" style={s('font-size: 15px;')} />
          </button>
        </div>

        <div style={s('display: flex; gap: 2px; padding: 14px 18px 0;')}>
          {tabs.map((t) => (
            <Hoverable
              key={t.label}
              as="button"
              onClick={t.pick}
              style={s(`padding: 7px 13px; cursor: pointer; border: 0; background: transparent; font-family: var(--font-heading); font-weight: 500; font-size: 13px; color: ${t.fg}; box-shadow: ${t.underline};`)}
              hoverStyle={s('color: #d2cefd')}
            >
              {t.label}
            </Hoverable>
          ))}
        </div>

        <div style={s('flex: 1; min-height: 0; overflow: auto; padding: 18px; display: flex; flex-direction: column; gap: 14px; box-shadow: inset 0 1px 0 var(--color-divider);')}>
          {st.advTab === 'Files' && (
            <div style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
              The file-handling switches here are the same global ones as on Library rules: Cancel undoes them, Apply and Save to preset keep them for every
              download.
            </div>
          )}
          {fields.map((f) => (
            <div key={f.id} style={s('display: flex; align-items: center; gap: 14px; padding-bottom: 12px; box-shadow: inset 0 -1px 0 var(--color-divider);')}>
              <div style={s('flex: 1; min-width: 0;')}>
                <div style={s('font-size: 13.5px;')}>{f.label}</div>
                <div title={f.flagHint} style={s('font-family: ui-monospace, monospace; font-size: 11px; color: color-mix(in srgb, var(--color-text) 45%, transparent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>
                  {f.flagHint}
                </div>
              </div>
              {f.isToggle && (
                <button
                  onClick={f.toggle}
                  style={s(`width: 42px; height: 24px; flex: none; border-radius: 12px; cursor: pointer; border: 1px solid ${f.border}; background: ${f.trackBg}; padding: 2px; display: flex; justify-content: ${f.justify};`)}
                >
                  <span style={s(`width: 18px; height: 18px; border-radius: 50%; background: ${f.knobBg};`)} />
                </button>
              )}
              {f.isSelect && (
                <div style={s('width: 250px; flex: none; position: relative; display: flex; align-items: center;')}>
                  <select className="input" value={f.value} onChange={(e) => f.set(e.target.value)} style={s('font-size: 13px; padding-right: 28px;')}>
                    {f.options.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <i className="ph ph-caret-down" style={s('position: absolute; right: 10px; font-size: 13px; color: var(--color-accent); pointer-events: none;')} />
                </div>
              )}
              {f.isText && (
                <input
                  className="input"
                  value={f.value}
                  onChange={(e) => f.set(e.target.value)}
                  placeholder={f.placeholder}
                  style={s('width: 250px; flex: none; font-family: ui-monospace, monospace; font-size: 12.5px;')}
                />
              )}
            </div>
          ))}
        </div>

        <div style={s('display: flex; align-items: center; gap: 8px; padding: 14px 18px; box-shadow: inset 0 1px 0 var(--color-divider);')}>
          <span style={s('flex: 1; font-size: 12px; color: color-mix(in srgb, var(--color-text) 45%, transparent);')}>
            Apply: this download only. Save to preset: every {presetLabel ?? 'preset'} download from now on, chips included.
          </span>
          <button className="btn btn-secondary" onClick={() => st.cancelAdv()}>
            Cancel
          </button>
          <button className="btn btn-secondary" onClick={() => st.applyAdv()} title="Use these settings for this download only — the preset stays as it is">
            Apply
          </button>
          <button className="btn btn-primary" onClick={() => st.saveAdvToPreset()}>
            Save to preset
          </button>
        </div>
      </div>
    </div>
  );
}
