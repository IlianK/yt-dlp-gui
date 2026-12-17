// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect } from 'react';
import { useYtDlpGui } from '../state/store';
import { CONF_MARKER, deriveAccessFields, deriveConfStatus, deriveEngineRows, deriveThrottleGuard } from '../state/derive';
import { s } from '../lib/css';
import { APP_VERSION } from '@shared/defaults';
import type { AppSettings } from '@shared/types';

export function SettingsScreen() {
  const st = useYtDlpGui();
  const accessFields = deriveAccessFields(st);
  const engineRows = deriveEngineRows(st);
  const throttleGuard = deriveThrottleGuard(st);
  const confStatus = deriveConfStatus(st);
  const allEnginesCurrent = st.engines.length > 0 && st.engines.every((e) => e.state === 'current');

  // The conf preview trails main's own debounced write; refresh a beat after
  // anything that feeds it changes.
  const confInputs = JSON.stringify([st.settings.access, st.settings.fileFlags, st.settings.libraryRoot, st.rules]);
  useEffect(() => {
    const t = setTimeout(() => void st.refreshConf(), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confInputs]);

  return (
    <div style={s('display: flex; flex-direction: column; gap: 22px;')}>
      <div>
        <h1 style={s('font-size: 34px; margin: 0 0 4px;')}>Settings</h1>
        <p className="text-muted" style={s('font-size: 13.5px; margin: 0;')}>
          Defaults for every download.
        </p>
      </div>

      <div className="card elev-sm" style={s('gap: 14px; padding: 18px;')}>
        <div style={s('display: flex; align-items: baseline; gap: 10px;')}>
          <h6 style={s('margin: 0;')}>Access &amp; network</h6>
          <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>
            A download's own Advanced → Network panel overrides anything here.
          </span>
        </div>
        <div style={s('display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 12px 14px;')}>
          {accessFields.map((a) => (
            <div key={a.id} className="field">
              <label>{a.label}</label>
              {a.isSelect && (
                <select className="input" value={a.value} onChange={(e) => a.set(e.target.value)} style={s('font-size: 13px;')}>
                  {a.options.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              )}
              {a.isText && (
                <input className="input" value={a.value} onChange={(e) => a.set(e.target.value)} placeholder={a.placeholder} style={s('font-family: ui-monospace, monospace; font-size: 12.5px;')} />
              )}
              {/* The flags this value really adds — empty when it adds none. */}
              <div
                title={a.flagHint}
                style={s('min-height: 1.3em; font-family: ui-monospace, monospace; font-size: 10.5px; margin-top: 4px; color: color-mix(in srgb, var(--color-text) 40%, transparent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}
              >
                {a.flagHint}
              </div>
            </div>
          ))}
        </div>
        <div
          style={s(
            `display: flex; align-items: center; gap: 10px; padding: 11px 13px; border-radius: var(--radius-md); background: ${throttleGuard.state === 'off' ? 'color-mix(in srgb, #e9e9ed 5%, transparent)' : 'var(--color-accent-900)'};`,
          )}
        >
          <i className={`ph ${throttleGuard.icon}`} style={s('font-size: 17px; color: var(--color-accent-300);')} />
          <span style={s('font-size: 12.5px; color: var(--color-accent-100);')}>{throttleGuard.text}</span>
        </div>
      </div>

      <div className="card elev-sm" style={s('gap: 14px; padding: 18px;')}>
        <div style={s('display: flex; align-items: baseline; gap: 10px;')}>
          <h6 style={s('margin: 0;')}>Engine &amp; updates</h6>
          <span style={s('flex: 1; font-size: 12px; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>
            yt-dlp-gui is a front end. These three pieces are what actually do the work — keep them current and most site breakages fix themselves.
          </span>
          {allEnginesCurrent && (
            <span style={s('display: flex; align-items: center; gap: 5px; font-size: 12px; color: #7fd88f;')}>
              <i className="ph ph-check-circle" style={s('font-size: 14px;')} />
              Up to date
            </span>
          )}
          <button className="btn btn-secondary" onClick={() => void st.checkEngines()} style={s('font-size: 12.5px;')}>
            <i className="ph ph-arrows-clockwise" style={s('font-size: 14px;')} />
            Check now
          </button>
        </div>
        {engineRows.map((e) => (
          <div key={e.key} style={s(`display: flex; align-items: center; gap: 16px; padding: 13px; border-radius: var(--radius-md); background: color-mix(in srgb, #e9e9ed 4%, transparent); box-shadow: ${e.ring};`)}>
            <i className={`ph ${e.icon}`} style={s('font-size: 22px; color: var(--color-accent); flex: none;')} />
            <div style={s('width: 190px; flex: none; display: flex; flex-direction: column; gap: 2px;')}>
              <div style={s('font-family: var(--font-heading); font-weight: 500; font-size: 14.5px;')}>{e.name}</div>
              <div style={s('font-size: 11.5px; color: color-mix(in srgb, var(--color-text) 50%, transparent);')}>{e.role}</div>
            </div>
            <div style={s('flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px;')}>
              <div style={s('display: flex; align-items: center; gap: 8px;')}>
                <span style={s('font-family: ui-monospace, monospace; font-size: 12.5px;')}>{e.version}</span>
                <span className={`tag ${e.tagClass}`}>{e.statusLabel}</span>
              </div>
              <div style={s('font-family: ui-monospace, monospace; font-size: 11px; color: color-mix(in srgb, var(--color-text) 42%, transparent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;')}>{e.path}</div>
            </div>
            <div className="field" style={s('width: 150px; flex: none;')}>
              {e.showChannel && (
                <>
                  <label>Channel</label>
                  <select className="input" value={e.channel} onChange={(ev) => void e.setChannel(ev.target.value)} style={s('font-size: 13px;')}>
                    {e.channels.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
            <button className={`btn ${e.btnClass}`} onClick={e.update} disabled={e.disabled} style={s('flex: none; min-width: 116px;')}>
              <i className={`ph ${e.btnIcon}`} style={s('font-size: 14px;')} />
              {e.btnLabel}
            </button>
          </div>
        ))}
        <div style={s('display: flex; align-items: flex-end; gap: 14px; flex-wrap: wrap;')}>
          <div className="field" style={s('width: 230px;')}>
            <label>Check automatically</label>
            <select className="input" value={st.settings.autoUpdate} onChange={(e) => st.setAutoUpdate(e.target.value as AppSettings['autoUpdate'])} style={s('font-size: 13px;')}>
              <option value="On launch">On launch</option>
              <option value="Never — I'll do it">Never — I'll do it</option>
            </select>
          </div>
          <div className="field" style={s('width: 230px;')}>
            <label>When an update lands</label>
            {/* yt-dlp is the only engine the app updates, so a stored "Install only yt-dlp"
                is shown as "Install quietly". */}
            <select
              className="input"
              value={st.settings.updatePolicy === 'Install only yt-dlp' ? 'Install quietly' : st.settings.updatePolicy}
              onChange={(e) => st.setUpdatePolicy(e.target.value as AppSettings['updatePolicy'])}
              style={s('font-size: 13px;')}
            >
              <option value="Ask me first">Ask me first</option>
              <option value="Install quietly">Install yt-dlp quietly</option>
            </select>
          </div>
          <span style={s('font-size: 12px; padding-bottom: 9px; color: color-mix(in srgb, var(--color-text) 45%, transparent);')}>
            yt-dlp-gui has no background scheduler — this only ever checks once, right when it starts, never while it's already running.
          </span>
        </div>
        <div style={s('display: flex; align-items: flex-end; gap: 14px; flex-wrap: wrap;')}>
          <div className="field" style={s('width: 230px;')}>
            <label>Parallel downloads</label>
            <select className="input" value={st.settings.parallelSlots} onChange={(e) => st.setParallelSlots(Number(e.target.value))} style={s('font-size: 13px;')}>
              {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <span style={s('font-size: 12px; padding-bottom: 9px; color: color-mix(in srgb, var(--color-text) 45%, transparent);')}>
            How many jobs the queue runs at once — not a yt-dlp setting, this is yt-dlp-gui's own. Takes effect on the very next job the queue starts.
          </span>
        </div>
      </div>

      <div className="card elev-sm" style={s('gap: 10px; padding: 16px;')}>
        <div style={s('display: flex; align-items: center; gap: 10px;')}>
          <div style={s('flex: 1; display: flex; flex-direction: column; gap: 3px;')}>
            <h6 style={s('margin: 0;')}>Backup</h6>
            <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
              Save your Presets and Library rules to a file, or bring them over from another machine.
            </span>
          </div>
          <button className="btn btn-secondary" style={s('font-size: 12.5px;')} onClick={() => void st.exportConfig()}>
            <i className="ph ph-export" style={s('font-size: 14px;')} />
            Export…
          </button>
          <button className="btn btn-secondary" style={s('font-size: 12.5px;')} onClick={() => void st.importConfig()}>
            <i className="ph ph-download-simple" style={s('font-size: 14px;')} />
            Import…
          </button>
        </div>
      </div>

      <div className="card elev-sm" style={s('gap: 10px; padding: 16px;')}>
        <div style={s('display: flex; align-items: center; gap: 10px;')}>
          <div style={s('flex: 1; display: flex; flex-direction: column; gap: 3px;')}>
            <div style={s('display: flex; align-items: center; gap: 8px;')}>
              <h6 style={s('margin: 0;')}>yt-dlp.conf</h6>
              <span className={`tag ${confStatus.tagClass}`} title={st.confPath}>
                {confStatus.label}
              </span>
            </div>
            <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
              Downloads started from yt-dlp-gui don't read any config file — they run exactly the command shown in the Command panel. This file only matters when you run
              yt-dlp yourself in a terminal. yt-dlp-gui keeps it in sync with the settings above only while its first line is the{' '}
              <code>{CONF_MARKER}</code> marker; if you had your own config there, or you delete that marker line, yt-dlp-gui leaves the file alone.
            </span>
          </div>
          <button className="btn btn-ghost" style={s('font-size: 12.5px;')} onClick={() => st.revealConf()}>
            Reveal file
          </button>
          <button className="btn btn-secondary" style={s('font-size: 12.5px;')} onClick={() => st.editConf()}>
            Edit by hand
          </button>
        </div>
        <pre style={s('margin: 0; padding: 13px; border-radius: var(--radius-md); background: #14161f; font-family: ui-monospace, monospace; font-size: 12px; line-height: 1.7; color: var(--color-neutral-300); overflow: auto;')}>
          {st.confText || '# nothing to show: the file is empty, unreadable or not written yet'}
        </pre>
      </div>

      <div className="card elev-sm" style={s('gap: 6px; padding: 16px;')}>
        <h6 style={s('margin: 0;')}>About</h6>
        <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
          yt-dlp-gui {APP_VERSION} — a front end for yt-dlp and ffmpeg. Free software under the GNU GPL v3 or later.
        </span>
        <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
          Only download content you have the right to download, and respect the terms of the sites you use and the copyright
          law where you live.
        </span>
        <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
          yt-dlp-gui is not meant for copyright infringement, and its developers don't condone it.
        </span>
        <span style={s('font-size: 12px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
          Not affiliated with or endorsed by YouTube, Google, or the yt-dlp and ffmpeg projects.
        </span>
        <div style={s('margin-top: 4px;')}>
          <button className="btn btn-secondary" style={s('font-size: 12.5px;')} onClick={() => st.openLicenses()}>
            <i className="ph ph-scroll" style={s('font-size: 14px;')} />
            Open-source licenses
          </button>
        </div>
      </div>
    </div>
  );
}
