// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useYtDlpGui } from '../state/store';
import { deriveNav } from '../state/derive';
import { s, SIDEBAR_WIDTH } from '../lib/css';
import { Hoverable } from '../lib/hover';

export function Sidebar() {
  const st = useYtDlpGui();
  const nav = deriveNav(st);
  const ytdlp = st.engines.find((e) => e.key === 'ytdlp');

  return (
    <div style={s(`width: ${SIDEBAR_WIDTH}px; flex: none; background: #1b1d2c; padding: 14px 10px; display: flex; flex-direction: column; gap: 2px; box-shadow: inset -1px 0 0 var(--color-divider);`)}>
      <div style={s('padding: 0 8px 12px; display: flex; align-items: baseline; gap: 8px;')}>
        <span style={s('font-family: var(--font-heading); font-weight: 500; font-size: 19px; letter-spacing: -0.02em;')}>yt-dlp-gui</span>
      </div>

      {nav.map((item) => (
        <Hoverable
          key={item.id}
          as="button"
          onClick={item.go}
          style={s(`display: flex; align-items: center; gap: 10px; width: 100%; padding: 8px 10px; border: 0; cursor: pointer; text-align: left; border-radius: var(--radius-md); font-family: var(--font-heading); font-weight: 500; font-size: 13.5px; background: ${item.bg}; color: ${item.fg}; box-shadow: ${item.ring};`)}
          hoverStyle={s('background: color-mix(in srgb, #e9e9ed 6%, transparent)')}
        >
          <i className={`ph ${item.icon}`} style={s('font-size: 17px; opacity: .9;')} />
          <span style={s('flex: 1;')}>{item.label}</span>
          {item.badge && (
            <span className="tag tag-accent" style={s('padding: 1px 7px; font-size: 10px;')}>
              {item.badge}
            </span>
          )}
        </Hoverable>
      ))}

      <div style={s('flex: 1;')} />

      <div style={s('padding: 10px; border-radius: var(--radius-md); background: color-mix(in srgb, #e9e9ed 4%, transparent); display: flex; flex-direction: column; gap: 4px;')}>
        <div style={s('font-size: 11px; color: color-mix(in srgb, var(--color-text) 55%, transparent);')}>
          {ytdlp ? `yt-dlp ${ytdlp.version}` : 'yt-dlp not detected'}
        </div>
        <div style={s(`display: flex; align-items: center; gap: 5px; font-size: 11px; color: ${ytdlp?.state === 'current' ? 'var(--color-accent-300)' : '#b5afe8'};`)}>
          <i className={`ph ${ytdlp?.state === 'current' ? 'ph-check-circle' : ytdlp?.state === 'missing' ? 'ph-warning' : ytdlp?.state === 'unknown' ? 'ph-question' : 'ph-arrow-circle-up'}`} style={s('font-size: 13px;')} />
          {ytdlp?.state === 'current' ? 'up to date' : ytdlp?.state === 'missing' ? 'install yt-dlp' : ytdlp?.state === 'outdated' ? 'update available' : ytdlp?.state === 'unknown' ? "couldn't check for updates" : 'checking…'}
        </div>
      </div>
    </div>
  );
}
