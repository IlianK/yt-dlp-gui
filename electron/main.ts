// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { app, BrowserWindow, Menu, nativeImage } from 'electron';
import path from 'node:path';
import { registerIpc } from './ipc';
import { shutdownQueues } from './queue';

// A plain path for the `icon` option doesn't resolve inside app.asar on Linux; nativeImage reads it via
// asar-aware fs. Only X11 uses it: Wayland takes the icon from the .desktop file (package.json build.icon).
const appIcon = nativeImage.createFromPath(path.join(__dirname, '../../build/icons/512x512.png'));

const isDev = process.env.NODE_ENV === 'development';

// A non-root electron-builder can't ship chrome-sandbox root-owned+setuid, so Chromium refuses to start;
// the app only loads its own bundled index.html, so running without the sandbox is low-risk.
app.commandLine.appendSwitch('no-sandbox');

// Electron shows a default File/Edit/View/Window/Help menu unless something
// replaces it — yt-dlp-gui has its own in-window title bar and no use for that menu.
Menu.setApplicationMenu(null);

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 920,
    minWidth: 980,
    minHeight: 620,
    backgroundColor: '#0f111c',
    // The taskbar/alt-tab icon on Linux; the launcher icon comes from build.icon, so both use the same file.
    icon: appIcon,
    // Frameless on Linux/Windows so TitleBar.tsx is the only chrome; macOS keeps
    // native traffic lights via `hiddenInset`, which TitleBar.tsx's left padding reserves space for.
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : undefined,
    frame: process.platform === 'darwin',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // A sandboxed preload can't require() `../shared/ipc` and needs a setuid chrome-sandbox (see no-sandbox);
      // contextIsolation is the boundary that matters, and no remote content is loaded.
      sandbox: false,
      // Chromium's spellchecker downloads its dictionaries from a Google CDN on Linux; the app's fields are links
      // and paths, where spellchecking only gets in the way.
      spellcheck: false,
    },
  });

  // The constructor `icon` doesn't always reach the X11 WM hints on Linux; setting it again is harmless.
  if (process.platform === 'linux') win.setIcon(appIcon);

  registerIpc(win);

  if (isDev) {
    void win.loadURL('http://localhost:5173');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    void win.loadFile(path.join(__dirname, '../../dist/index.html'));
  }
}

// One instance only: a second one would restore and run the same queue and overwrite the data file.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(createWindow);
}

// Quits on macOS too: registerIpc() registers global ipcMain handlers, so a second
// createWindow() would throw on re-registration and leave a blank window.
app.on('window-all-closed', () => {
  app.quit();
});

// Before quitting, kill each download's process tree (an orphaned ffmpeg step would run on) and flush the
// debounced queue save; the timeout keeps a stuck write from blocking quit.
const QUIT_FLUSH_TIMEOUT_MS = 3_000;
let queueFlushed = false;
app.on('before-quit', (event) => {
  if (queueFlushed) return;
  event.preventDefault();
  queueFlushed = true;
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, QUIT_FLUSH_TIMEOUT_MS));
  void Promise.race([shutdownQueues().catch(() => {}), timeout]).finally(() => app.quit());
});
