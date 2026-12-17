// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from 'react';
import { useYtDlpGui } from '../state/store';
import { s, OVERLAY_INSET } from '../lib/css';
import { THIRD_PARTY, type LicenseText, type ThirdPartyComponent } from '@shared/thirdParty';
import electronLicense from '../licenses/electron.txt?raw';
import reactLicense from '../licenses/react.txt?raw';
import zustandLicense from '../licenses/zustand.txt?raw';
import phosphorLicense from '../licenses/phosphor-icons.txt?raw';
import interLicense from '../assets/fonts/OFL.txt?raw';

const TEXTS: Record<Exclude<LicenseText, 'chromium'>, string> = {
  electron: electronLicense,
  react: reactLicense,
  zustand: zustandLicense,
  'phosphor-icons': phosphorLicense,
  inter: interLicense,
};

const muted = (pct: number) => `color: color-mix(in srgb, var(--color-text) ${pct}%, transparent);`;

/** Settings → About → Open-source licenses: everything bundled in the package, its license and its source. */
export function LicensesModal() {
  const onClose = useYtDlpGui((st) => st.closeLicenses);
  const [shown, setShown] = useState<ThirdPartyComponent | null>(null);
  const [chromiumMissing, setChromiumMissing] = useState(false);

  const openText = async (c: ThirdPartyComponent) => {
    if (c.text !== 'chromium') return setShown(c);
    setChromiumMissing(!(await window.ytdlpgui.openChromiumLicenses()));
  };

  return (
    <div
      onClick={onClose}
      style={s(`position: absolute; ${OVERLAY_INSET}; display: grid; place-items: center; padding: 30px; background: color-mix(in srgb, #292b31 62%, transparent); z-index: 20;`)}
    >
      <div
        role="dialog"
        aria-label="Open-source licenses"
        onClick={(e) => e.stopPropagation()}
        style={s('width: min(720px, 100%); max-height: 100%; display: flex; flex-direction: column; gap: 14px; padding: 18px; border-radius: var(--radius-lg); background: var(--color-surface); box-shadow: var(--shadow-lg);')}
      >
        <div style={s('display: flex; align-items: center; gap: 10px;')}>
          {shown && (
            <button className="btn btn-ghost" style={s('font-size: 12.5px;')} onClick={() => setShown(null)}>
              <i className="ph ph-arrow-left" style={s('font-size: 14px;')} />
              Back
            </button>
          )}
          <div style={s('flex: 1; font-family: var(--font-heading); font-weight: 500; font-size: 18px;')}>
            {shown ? `${shown.name} — ${shown.license}` : 'Open-source licenses'}
          </div>
          <button className="btn btn-secondary" style={s('font-size: 12.5px;')} onClick={onClose}>
            Close
          </button>
        </div>

        {shown ? (
          <pre style={s('margin: 0; padding: 13px; overflow: auto; border-radius: var(--radius-md); background: #14161f; font-family: ui-monospace, monospace; font-size: 12px; line-height: 1.6; white-space: pre-wrap; color: var(--color-neutral-300);')}>
            {TEXTS[shown.text as Exclude<LicenseText, 'chromium'>]}
          </pre>
        ) : (
          <div style={s('display: flex; flex-direction: column; gap: 10px; overflow: auto;')}>
            <span style={s(`font-size: 12.5px; line-height: 1.55; ${muted(60)}`)}>
              Software bundled with yt-dlp-gui (not yt-dlp or ffmpeg: it runs the copies installed on your system).
            </span>
            {THIRD_PARTY.map((c) => (
              <div key={c.name} style={s('display: flex; align-items: center; gap: 12px; padding: 11px 13px; border-radius: var(--radius-md); background: color-mix(in srgb, var(--color-text) 4%, transparent);')}>
                <div style={s('flex: 1; display: flex; flex-direction: column; gap: 2px; min-width: 0;')}>
                  <span style={s('font-size: 13.5px;')}>{c.name}</span>
                  <span style={s(`font-size: 12px; ${muted(55)}`)}>
                    {c.role} · {c.license}
                  </span>
                  {c.text === 'chromium' && chromiumMissing && (
                    <span style={s(`font-size: 12px; ${muted(55)}`)}>
                      LICENSES.chromium.html wasn't found next to the app. It's on the project page.
                    </span>
                  )}
                </div>
                <button className="btn btn-ghost" style={s('font-size: 12.5px;')} onClick={() => void window.ytdlpgui.openThirdPartySource(c.source)}>
                  <i className="ph ph-arrow-square-out" style={s('font-size: 14px;')} />
                  Project page
                </button>
                <button className="btn btn-secondary" style={s('font-size: 12.5px;')} onClick={() => void openText(c)}>
                  {c.text === 'chromium' ? 'Open license list' : 'License'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
