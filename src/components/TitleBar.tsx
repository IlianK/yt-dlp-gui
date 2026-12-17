// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useState } from 'react';
import { useYtDlpGui } from '../state/store';
import { s, TITLEBAR_HEIGHT } from '../lib/css';
import { Hoverable } from '../lib/hover';

const BAR_HEIGHT = TITLEBAR_HEIGHT;
const WIN_BTN_WIDTH = 46; // standard Windows/GNOME edge-button width

export function TitleBar() {
  const presets = useYtDlpGui((st) => st.presets);
  const presetKey = useYtDlpGui((st) => st.draft.presetKey);
  const setScreen = useYtDlpGui((st) => st.setScreen);
  // Overlays stop below this bar so the window buttons stay usable; the bar's own
  // controls must not act behind an open dialog.
  const dialogOpen = useYtDlpGui((st) => st.advOpen || st.importOpen || !!st.confirmDialog || st.globalSearchOpen);
  const presetLabel = presets.find((p) => p.key === presetKey)?.label ?? '';

  // macOS keeps its native traffic lights (`hiddenInset`, see main.ts), so this bar leaves room
  // for them; elsewhere the window is frameless and this bar is the only chrome.
  const isMac = window.ytdlpgui.platform === 'darwin';
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (isMac) return;
    void window.ytdlpgui.isWindowMaximized().then(setIsMaximized);
    return window.ytdlpgui.onWindowMaximizedChange(setIsMaximized);
  }, [isMac]);

  // Window buttons sit flush in the top-right corner at full bar height (easy to hit, like a
  // native title bar), so they live outside the padded content row.
  const controlsWidth = isMac ? 0 : WIN_BTN_WIDTH * 3;

  return (
    <div
      style={s(`height: ${BAR_HEIGHT}px; flex: none; display: flex; align-items: stretch; background: #1b1d2c; box-shadow: inset 0 -1px 0 var(--color-divider);`)}
    >
      <div
        style={s(
          `flex: 1; display: flex; align-items: center; gap: 12px; padding: 0 12px 0 ${isMac ? '78px' : '12px'}; -webkit-app-region: drag;`,
        )}
        onDoubleClick={() => !isMac && void window.ytdlpgui.toggleMaximizeWindow()}
      >
        {/* Balances controlsWidth so the label is centered on the whole bar, not just this row. */}
        <div style={s(`width: ${controlsWidth}px; flex: none;`)} />
        <div style={s('flex: 1; text-align: center; font-family: var(--font-heading); font-weight: 500; font-size: 13px; letter-spacing: 0.02em; color: color-mix(in srgb, var(--color-text) 70%, transparent);')}>
          yt-dlp-gui
        </div>
        <div style={s('display: flex; align-items: center; gap: 8px; -webkit-app-region: no-drag;')}>
          <span className="tag tag-neutral" style={s('gap: 5px;')}>
            <i className="ph ph-lightning" style={s('font-size: 12px;')} />
            {presetLabel}
          </span>
          <button
            className="btn btn-icon btn-secondary"
            onClick={() => useYtDlpGui.getState().openGlobalSearch()}
            disabled={dialogOpen}
            style={s('border-color: transparent; width: 28px; height: 28px;')}
            title={`Search (${isMac ? 'Cmd' : 'Ctrl'}+K)`}
          >
            <i className="ph ph-magnifying-glass" style={s('font-size: 14px;')} />
          </button>
          <button className="btn btn-icon btn-secondary" onClick={() => setScreen('settings')} disabled={dialogOpen} style={s('border-color: transparent; width: 28px; height: 28px;')} title="Settings">
            <i className="ph ph-gear" style={s('font-size: 15px;')} />
          </button>
        </div>
      </div>
      {!isMac && (
        <div style={s('display: flex; align-items: stretch; -webkit-app-region: no-drag;')}>
          <Hoverable
            as="button"
            onClick={() => void window.ytdlpgui.minimizeWindow()}
            title="Minimize"
            style={s(`width: ${WIN_BTN_WIDTH}px; display: grid; place-items: center; border: none; background: transparent; color: var(--color-text); cursor: pointer;`)}
            hoverStyle={{ background: 'color-mix(in srgb, #e9e9ed 10%, transparent)' }}
          >
            <i className="ph ph-minus" style={s('font-size: 13px;')} />
          </Hoverable>
          <Hoverable
            as="button"
            onClick={() => void window.ytdlpgui.toggleMaximizeWindow()}
            title={isMaximized ? 'Restore' : 'Maximize'}
            style={s(`width: ${WIN_BTN_WIDTH}px; display: grid; place-items: center; border: none; background: transparent; color: var(--color-text); cursor: pointer;`)}
            hoverStyle={{ background: 'color-mix(in srgb, #e9e9ed 10%, transparent)' }}
          >
            <i className={`ph ${isMaximized ? 'ph-corners-in' : 'ph-square'}`} style={s('font-size: 12px;')} />
          </Hoverable>
          <Hoverable
            as="button"
            onClick={() => void window.ytdlpgui.closeWindow()}
            title="Close"
            style={s(`width: ${WIN_BTN_WIDTH}px; display: grid; place-items: center; border: none; background: transparent; color: var(--color-text); cursor: pointer;`)}
            hoverStyle={{ background: '#e5484d', color: '#ffffff' }}
          >
            <i className="ph ph-x" style={s('font-size: 15px;')} />
          </Hoverable>
        </div>
      )}
    </div>
  );
}
