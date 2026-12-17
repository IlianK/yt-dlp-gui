// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

// A render error anywhere (say, a preset in an unexpected shape) would
// otherwise unmount the whole tree and leave a blank window with no way out.
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('yt-dlp-gui render error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="ytdlpgui-shell" style={{ display: 'grid', placeItems: 'center', padding: 30 }}>
        <div className="card" style={{ maxWidth: 560, padding: 20, gap: 12, border: '1px solid #b5afe8' }}>
          <strong>yt-dlp-gui ran into an error drawing this screen.</strong>
          <div className="text-muted" style={{ fontSize: 13, fontFamily: 'ui-monospace, monospace', whiteSpace: 'pre-wrap' }}>
            {this.state.error.message}
          </div>
          <div className="text-muted" style={{ fontSize: 13 }}>
            Reloading starts it again from your saved settings. Your queue keeps running in the background either way.
          </div>
          {/* No TitleBar here (it reads the possibly crashed store), and the window is frameless
              on Linux/Windows, so this is the only way to close it with the mouse. */}
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload
            </button>
            <button className="btn btn-secondary" onClick={() => void window.ytdlpgui?.closeWindow?.()}>
              Close window
            </button>
          </div>
        </div>
      </div>
    );
  }
}
