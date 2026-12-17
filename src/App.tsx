// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect } from 'react';
import { useYtDlpGui } from './state/store';
import type { Screen } from './state/store';
import { s } from './lib/css';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { CommandDrawer } from './components/CommandDrawer';
import { AdvancedModal } from './components/AdvancedModal';
import { ImportModal } from './components/ImportModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { LicensesModal } from './components/LicensesModal';
import { GlobalSearch } from './components/GlobalSearch';
import { DownloadScreen } from './screens/DownloadScreen';
import { QueueScreen } from './screens/QueueScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { PresetsScreen } from './screens/PresetsScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { SettingsScreen } from './screens/SettingsScreen';

export default function App() {
  const ready = useYtDlpGui((st) => st.ready);
  const loadError = useYtDlpGui((st) => st.loadError);
  const screen = useYtDlpGui((st) => st.screen);
  const cmdOpen = useYtDlpGui((st) => st.cmdOpen);
  const advOpen = useYtDlpGui((st) => st.advOpen);
  const importOpen = useYtDlpGui((st) => st.importOpen);
  const licensesOpen = useYtDlpGui((st) => st.licensesOpen);
  const actionError = useYtDlpGui((st) => st.actionError);
  const dismissActionError = useYtDlpGui((st) => st.dismissActionError);
  const init = useYtDlpGui((st) => st.init);

  useEffect(() => {
    void init();
  }, [init]);

  // Global accelerators. The effect runs once, so the handler reads fresh state via getState()
  // instead of closing over the mount-time selectors.
  useEffect(() => {
    const NAV_SCREENS: Screen[] = ['download', 'queue', 'library', 'presets', 'history', 'settings'];
    const handler = (e: KeyboardEvent) => {
      const st = useYtDlpGui.getState();
      if (e.key === 'Escape') {
        // Highest z-index first: search 40, confirm 30, import/advanced/licenses 20.
        if (st.globalSearchOpen) st.closeGlobalSearch();
        else if (st.confirmDialog) st.resolveConfirm(false);
        else if (st.importOpen) st.closeImport();
        else if (st.advOpen) st.cancelAdv();
        else if (st.licensesOpen) st.closeLicenses();
        return;
      }
      // Search and screen shortcuts would act behind an open dialog, so they wait until it closes.
      if (st.confirmDialog || st.advOpen || st.importOpen || st.licensesOpen) return;
      const accel = e.ctrlKey || e.metaKey;
      if (accel && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        st.openGlobalSearch();
        return;
      }
      if (st.globalSearchOpen) return;
      if (accel && /^[1-6]$/.test(e.key)) {
        e.preventDefault();
        st.setScreen(NAV_SCREENS[Number(e.key) - 1]);
        return;
      }
      const target = e.target as HTMLElement | null;
      const typing = !!target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
      if (e.key === '/' && !typing) {
        e.preventDefault();
        st.setScreen('download');
        st.requestUrlFocus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  if (!ready) {
    return (
      <div className="ytdlpgui-shell">
        <div style={{ color: 'var(--color-text)', opacity: 0.6, fontFamily: 'var(--font-heading)' }}>Starting yt-dlp-gui…</div>
      </div>
    );
  }

  return (
    <div className="ytdlpgui-shell">
      <div className="ytdlpgui-window">
        <TitleBar />

        <div style={s('flex: 1; min-height: 0; display: flex;')}>
          <Sidebar />

          <div style={s(`flex: 1; min-width: 0; overflow: auto; padding: 30px 34px 24px; margin-bottom: ${cmdOpen ? '300px' : '44px'};`)}>
            {loadError && (
              <div className="card" style={s('margin-bottom: 16px; border: 1px solid #b5afe8; padding: 12px 14px;')}>
                <strong>yt-dlp-gui couldn't load its saved data.</strong>
                <div className="text-muted" style={s('font-size: 13px;')}>{loadError}</div>
              </div>
            )}
            {actionError && (
              <div className="card" style={s('margin-bottom: 16px; border: 1px solid #b5afe8; padding: 12px 14px; display: flex; align-items: flex-start; gap: 10px;')}>
                <i className="ph ph-warning" style={s('color: #b5afe8; font-size: 16px; margin-top: 2px;')} />
                <div style={s('flex: 1;')}>{actionError}</div>
                <button className="btn btn-ghost" style={s('font-size: 12px;')} onClick={dismissActionError}>
                  Dismiss
                </button>
              </div>
            )}
            {screen === 'download' && <DownloadScreen />}
            {screen === 'queue' && <QueueScreen />}
            {screen === 'library' && <LibraryScreen />}
            {screen === 'presets' && <PresetsScreen />}
            {screen === 'history' && <HistoryScreen />}
            {screen === 'settings' && <SettingsScreen />}
          </div>
        </div>

        {advOpen && <AdvancedModal />}
        {importOpen && <ImportModal />}
        {licensesOpen && <LicensesModal />}
        <GlobalSearch />
        <ConfirmDialog />

        <CommandDrawer />
      </div>
    </div>
  );
}
