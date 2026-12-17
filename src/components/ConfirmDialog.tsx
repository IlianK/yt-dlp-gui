// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useYtDlpGui } from '../state/store';
import { s, OVERLAY_INSET } from '../lib/css';

// In-app stand-in for window.confirm, whose native OS chrome clashes with the app.
// Renders whatever st.confirm(...) queued.
export function ConfirmDialog() {
  const st = useYtDlpGui();
  const dialog = st.confirmDialog;
  if (!dialog) return null;

  return (
    <div style={s(`position: absolute; ${OVERLAY_INSET}; display: grid; place-items: center; padding: 30px; background: color-mix(in srgb, #292b31 62%, transparent); z-index: 30;`)}>
      <div style={s('width: min(440px, 100%); display: flex; flex-direction: column; gap: 14px; padding: 18px; border-radius: var(--radius-lg); background: var(--color-surface); box-shadow: var(--shadow-lg);')}>
        <div style={s('font-family: var(--font-heading); font-weight: 500; font-size: 18px;')}>{dialog.title ?? 'Are you sure?'}</div>
        <div style={s('font-size: 13.5px; line-height: 1.55; white-space: pre-line; color: color-mix(in srgb, var(--color-text) 82%, transparent);')}>{dialog.body}</div>
        <div style={s('display: flex; justify-content: flex-end; gap: 8px; margin-top: 2px;')}>
          <button className="btn btn-secondary" onClick={() => st.resolveConfirm(false)}>
            Cancel
          </button>
          <button
            autoFocus
            className="btn btn-primary"
            onClick={() => st.resolveConfirm(true)}
            style={dialog.danger ? s('color: #b5afe8; border-color: #b5afe8;') : undefined}
          >
            {dialog.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
