// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../shared/ipc';
import type { YtDlpGuiApi } from '../shared/ipc';

const api: YtDlpGuiApi = {
  platform: process.platform,
  getAppData: () => ipcRenderer.invoke(IPC.getAppData),
  saveSettings: (settings) => ipcRenderer.invoke(IPC.saveSettings, settings),
  saveRules: (rules) => ipcRenderer.invoke(IPC.saveRules, rules),
  savePresets: (presets) => ipcRenderer.invoke(IPC.savePresets, presets),
  saveAll: (data) => ipcRenderer.invoke(IPC.saveAll, data),
  chooseFolder: (defaultPath) => ipcRenderer.invoke(IPC.chooseFolder, defaultPath),
  probeUrl: (url, network) => ipcRenderer.invoke(IPC.probeUrl, url, network),
  startDownload: (payload) => ipcRenderer.invoke(IPC.startDownload, payload),
  importBatch: (payload) => ipcRenderer.invoke(IPC.importBatch, payload),
  toggleJob: (id) => ipcRenderer.invoke(IPC.toggleJob, id),
  removeJob: (id) => ipcRenderer.invoke(IPC.removeJob, id),
  reorderQueueJob: (id, toIndex) => ipcRenderer.invoke(IPC.reorderQueueJob, id, toIndex),
  revealJob: (id) => ipcRenderer.invoke(IPC.revealJob, id),
  revealPath: (path) => ipcRenderer.invoke(IPC.revealPath, path),
  clearFinished: () => ipcRenderer.invoke(IPC.clearFinished),
  pauseAll: () => ipcRenderer.invoke(IPC.pauseAll),
  resumeAll: () => ipcRenderer.invoke(IPC.resumeAll),
  getQueue: () => ipcRenderer.invoke(IPC.getQueue),
  onQueueUpdate: (cb) => {
    const handler = (_e: unknown, jobs: Parameters<typeof cb>[0]) => cb(jobs);
    ipcRenderer.on(IPC.queueUpdate, handler);
    return () => ipcRenderer.removeListener(IPC.queueUpdate, handler);
  },
  getEngines: () => ipcRenderer.invoke(IPC.getEngines),
  setEngineChannel: (key, channel) => ipcRenderer.invoke(IPC.setEngineChannel, key, channel),
  updateEngine: (key) => ipcRenderer.invoke(IPC.updateEngine, key),
  checkEngines: () => ipcRenderer.invoke(IPC.checkEngines),
  readConf: () => ipcRenderer.invoke(IPC.readConf),
  revealConf: () => ipcRenderer.invoke(IPC.revealConf),
  editConf: () => ipcRenderer.invoke(IPC.editConf),
  openThirdPartySource: (url) => ipcRenderer.invoke(IPC.openThirdPartySource, url),
  openChromiumLicenses: () => ipcRenderer.invoke(IPC.openChromiumLicenses),
  getHistory: () => ipcRenderer.invoke(IPC.getHistory),
  onHistoryUpdate: (cb) => {
    const handler = (_e: unknown, history: Parameters<typeof cb>[0]) => cb(history);
    ipcRenderer.on(IPC.historyUpdate, handler);
    return () => ipcRenderer.removeListener(IPC.historyUpdate, handler);
  },
  deleteHistoryEntries: (ids) => ipcRenderer.invoke(IPC.deleteHistoryEntries, ids),
  clearHistory: () => ipcRenderer.invoke(IPC.clearHistory),
  getArchiveCount: () => ipcRenderer.invoke(IPC.getArchiveCount),
  onArchiveCountUpdate: (cb) => {
    const handler = (_e: unknown, count: Parameters<typeof cb>[0]) => cb(count);
    ipcRenderer.on(IPC.archiveCountUpdate, handler);
    return () => ipcRenderer.removeListener(IPC.archiveCountUpdate, handler);
  },
  listArchiveEntries: () => ipcRenderer.invoke(IPC.listArchiveEntries),
  getArchiveMeta: () => ipcRenderer.invoke(IPC.getArchiveMeta),
  onArchiveMetaUpdate: (cb) => {
    const handler = (_e: unknown, meta: Parameters<typeof cb>[0]) => cb(meta);
    ipcRenderer.on(IPC.archiveMetaUpdate, handler);
    return () => ipcRenderer.removeListener(IPC.archiveMetaUpdate, handler);
  },
  removeArchiveIds: (ids) => ipcRenderer.invoke(IPC.removeArchiveIds, ids),
  clearArchive: () => ipcRenderer.invoke(IPC.clearArchive),
  onWatchedPlaylistsUpdate: (cb) => {
    const handler = (_e: unknown, list: Parameters<typeof cb>[0]) => cb(list);
    ipcRenderer.on(IPC.watchedPlaylistsUpdate, handler);
    return () => ipcRenderer.removeListener(IPC.watchedPlaylistsUpdate, handler);
  },
  checkWatchedPlaylistNow: (id) => ipcRenderer.invoke(IPC.checkWatchedPlaylistNow, id),
  removeWatchedPlaylist: (id) => ipcRenderer.invoke(IPC.removeWatchedPlaylist, id),
  downloadAgain: (id) => ipcRenderer.invoke(IPC.downloadAgain, id),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  exportPresetsAndRules: () => ipcRenderer.invoke(IPC.exportPresetsAndRules),
  importPresetsAndRules: () => ipcRenderer.invoke(IPC.importPresetsAndRules),
  minimizeWindow: () => ipcRenderer.invoke(IPC.windowMinimize),
  toggleMaximizeWindow: () => ipcRenderer.invoke(IPC.windowToggleMaximize),
  closeWindow: () => ipcRenderer.invoke(IPC.windowClose),
  isWindowMaximized: () => ipcRenderer.invoke(IPC.windowIsMaximized),
  onWindowMaximizedChange: (cb) => {
    const handler = (_e: unknown, isMaximized: boolean) => cb(isMaximized);
    ipcRenderer.on(IPC.windowMaximizedChange, handler);
    return () => ipcRenderer.removeListener(IPC.windowMaximizedChange, handler);
  },
};

contextBridge.exposeInMainWorld('ytdlpgui', api);
