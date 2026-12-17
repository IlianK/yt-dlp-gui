// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { BrowserWindow, clipboard, dialog, ipcMain, shell, Notification, powerSaveBlocker } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { IPC } from '../shared/ipc';
import type { ImportBatchPayload, ImportConfigResponse, ProbeResponse, StartDownloadPayload } from '../shared/ipc';
import { loadData, updateData, expandHome, normalizeImportedConfig } from './store';
import { findBinary } from './paths';
import { probeUrl as probeUrlImpl, isPlaylistUrl, countArchiveIds, clearArchiveFile, listArchiveEntries, removeIdsFromArchive } from './ytdlpBin';
import { lookupArgs } from '../shared/lookupArgs';
import { QueueManager, historyEntryFromJob, archiveMetaFromJob, HELD_BY_PAUSE_ALL_STAGE } from './queue';
import { destFolder } from '../shared/commandBuilder';
import { ENGINE_CHANNELS, probeEngines, updateYtdlp } from './engine';
import { effectiveConfPath, readConfFile, writeConfFile } from './conf';
import { MAX_PARALLEL_SLOTS } from '../shared/defaults';
import { isThirdPartySource } from '../shared/thirdParty';
import type { AccessState, AppData, DownloadSpec, EngineChannels, FieldState, QueueJob, WatchedPlaylist } from '../shared/types';

// The startup sweep re-checks a watched playlist at most this often, so relaunching
// the app repeatedly doesn't re-run every watched playlist.
const WATCH_RECHECK_INTERVAL_MS = 60 * 60 * 1000;

/** The stage importBatch gives an "Overnight (00:00–07:00)" job. The
 *  overnight timer in registerIpc starts paused jobs carrying exactly this. */
export const OVERNIGHT_STAGE = 'waiting — overnight window';
const OVERNIGHT_CHECK_MS = 60 * 1000;

/** Local time 00:00–06:59. */
export function inOvernightWindow(now: Date): boolean {
  return now.getHours() < 7;
}

/** The URL is the last argument of every yt-dlp run, so only a plain http(s) link may get there (text
 *  starting with "-" would be parsed as an option). Callers check trimUrl(x) and pass that value on. */
export function isHttpUrl(s: unknown): s is string {
  if (typeof s !== 'string' || !/^https?:\/\//i.test(s)) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Pasted links often carry surrounding whitespace; yt-dlp strips it itself, so it is stripped here too. */
export function trimUrl(u: unknown): unknown {
  return typeof u === 'string' ? u.trim() : u;
}

function notALinkMessage(bad: unknown[]): string {
  const shown = bad.slice(0, 3).map((u) => `"${String(u).slice(0, 80)}"`).join(', ');
  const more = bad.length > 3 ? ` and ${bad.length - 3} more` : '';
  return `Only full web links starting with http:// or https:// can be downloaded — not ${shown}${more}.`;
}

/** `target` is `root` itself or somewhere inside it. path.relative rather than a startsWith(root + sep)
 *  test, which never matches under a drive root like `E:\`. */
export function isWithin(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

/** The real (symlink- and ".."-free) path of an existing directory, or null. */
async function realDir(p: string): Promise<string | null> {
  try {
    const real = await fs.realpath(path.resolve(expandHome(p)));
    return (await fs.stat(real)).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

let ytdlpPathCache: string | null | undefined;

async function getYtdlpBin(): Promise<string | null> {
  if (ytdlpPathCache === undefined) ytdlpPathCache = await findBinary('yt-dlp');
  return ytdlpPathCache;
}

// The lookup against GitHub only runs on its own when the user hasn't
// chosen "Never" for automatic checks; "Check now" and an update always do it.
const autoCheckLatest = (data: AppData) => ({ checkLatest: data.settings.autoUpdate !== "Never — I'll do it" });

// The config file only matters to a terminal yt-dlp (downloads from here run
// with --ignore-config), so failing to write it must never fail a save.
const syncConf = (data: AppData) => writeConfFile(data).catch(() => false);

export function registerIpc(win: BrowserWindow) {
  const send = (channel: string, payload: unknown) => {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  };

  // Mirrors settings.access; the long-lived queue manager reads this instead of reloading the store.
  let accessSnapshot: AccessState = {};
  // Same for yt-dlp-gui's own queue behaviours, acted on by the queue.on('update') handler below.
  let behaviourSnapshot = { notify: true, sleepwake: true };
  const readBehaviour = (data: AppData) => ({
    notify: !!data.settings.behaviour.find((b) => b.key === 'notify')?.on,
    sleepwake: !!data.settings.behaviour.find((b) => b.key === 'sleepwake')?.on,
  });
  // QueueManager.pump() reads this on every call, so a Settings change applies at the next slot check.
  let maxSlotsSnapshot = MAX_PARALLEL_SLOTS;

  const queue = new QueueManager(
    getYtdlpBin,
    () => accessSnapshot,
    async (job, spec) => {
      // Archive metadata only for ids actually written to archive.txt (spec.fileFlags.archive).
      // One job can cover many videos (playlist/channel/batch), hence a list.
      const metas = spec.fileFlags.archive ? archiveMetaFromJob(job, spec) : [];
      const data = await updateData((d) => {
        d.history.unshift({ ...historyEntryFromJob(job, spec), presetKey: spec.presetKey, ruleKey: spec.ruleKey });
        if (d.history.length > 500) d.history.length = 500;
        for (const meta of metas) d.archiveMeta[meta.videoId] = meta;
      });
      // A completed job changes history, archive count and archive meta; push them all to the window.
      send(IPC.historyUpdate, data.history);
      send(IPC.archiveCountUpdate, await countArchiveIds(data.settings.libraryRoot));
      if (metas.length) send(IPC.archiveMetaUpdate, data.archiveMeta);
    },
    () => maxSlotsSnapshot,
    async (entries) => {
      await updateData((d) => {
        d.queue = entries;
      });
    },
  );
  // OS-level effects of the Queue screen's notify/keep-awake settings, driven off the same event
  // that forwards every queue change to the renderer.
  let sleepBlockerId: number | null = null;
  let queueWasActive = false;
  let doneSinceIdle = 0;
  let lastDoneCount = 0;
  // Failures notify right away, once per failure: an id is dropped when its job leaves `err`
  // (deleted or retried), so a later failure of the same job notifies again.
  const notifiedErrIds = new Set<string>();
  const notify = (body: string) => {
    try {
      new Notification({ title: 'yt-dlp-gui', body }).show();
    } catch {
      // Notifications aren't available on every platform/session type; never fail the queue over it.
    }
  };
  queue.on('update', (jobs: QueueJob[]) => {
    send(IPC.queueUpdate, jobs);

    const doneCount = jobs.filter((j) => j.status === 'done').length;
    if (doneCount > lastDoneCount) doneSinceIdle += doneCount - lastDoneCount;
    lastDoneCount = doneCount;

    const active = jobs.some((j) => j.status === 'run' || j.status === 'wait');
    // Overnight jobs need the machine awake until their window opens; jobs held by Pause all don't.
    const keepAwake = jobs.some(
      (j) => j.status === 'run' || (j.status === 'wait' && j.stage !== HELD_BY_PAUSE_ALL_STAGE) || (j.status === 'paused' && j.stage === OVERNIGHT_STAGE),
    );
    const behaviour = behaviourSnapshot;

    if (behaviour.sleepwake && keepAwake && sleepBlockerId === null) {
      sleepBlockerId = powerSaveBlocker.start('prevent-app-suspension');
    } else if ((!behaviour.sleepwake || !keepAwake) && sleepBlockerId !== null) {
      powerSaveBlocker.stop(sleepBlockerId);
      sleepBlockerId = null;
    }

    if (behaviour.notify) {
      const currentlyErr = new Set(jobs.filter((j) => j.status === 'err').map((j) => j.id));
      for (const job of jobs) {
        if (job.status === 'err' && !notifiedErrIds.has(job.id)) {
          notifiedErrIds.add(job.id);
          notify(`${job.title} failed: ${job.error || 'see the log for details'}`);
        }
      }
      for (const id of notifiedErrIds) if (!currentlyErr.has(id)) notifiedErrIds.delete(id);
    }

    if (queueWasActive && !active && behaviour.notify && doneSinceIdle > 0) {
      notify(`${doneSinceIdle} download${doneSinceIdle === 1 ? '' : 's'} finished`);
    }
    if (!active) doneSinceIdle = 0;
    queueWasActive = active;
  });

  // Starts Batch import's paused OVERNIGHT_STAGE jobs once local time is inside the window
  // (checked every minute, after restore and after an import). A global "Pause all" still wins.
  const startOvernightJobs = () => {
    if (queue.isGloballyPaused || !inOvernightWindow(new Date())) return;
    for (const j of [...queue.jobs]) if (j.status === 'paused' && j.stage === OVERNIGHT_STAGE) queue.togglePrimary(j.id);
  };
  const overnightTimer = setInterval(startOvernightJobs, OVERNIGHT_CHECK_MS);
  win.on('closed', () => clearInterval(overnightTimer));

  /** Reruns a watched playlist, reusing its pending job: two runs would share .part files and archive.txt.
   *  A failed job is retried, a paused one only if `resumePaused`. Returns whether a run is queued or running. */
  const recheckWatched = (wp: WatchedPlaylist, resumePaused: boolean): boolean => {
    const pending = queue.jobs.filter((j) => j.url === wp.spec.url && j.status !== 'done');
    if (pending.some((j) => j.status === 'run' || j.status === 'wait')) return true;
    const again = pending.find((j) => j.status === 'err') ?? (resumePaused ? pending.find((j) => j.status === 'paused') : undefined);
    if (again) {
      queue.togglePrimary(again.id);
      return true;
    }
    if (pending.length) return false;
    queue.enqueue(wp.spec, wp.title, wp.icon, wp.presetLabel, wp.dest);
    return true;
  };

  ipcMain.handle(IPC.getAppData, async () => {
    const data = await loadData();
    accessSnapshot = data.settings.access;
    behaviourSnapshot = readBehaviour(data);
    maxSlotsSnapshot = data.settings.parallelSlots;
    return data;
  });

  ipcMain.handle(IPC.saveSettings, async (_e, settings: AppData['settings']) => {
    const data = await updateData((d) => {
      d.settings = { ...settings, libraryRoot: expandHome(settings.libraryRoot) };
    });
    accessSnapshot = data.settings.access;
    behaviourSnapshot = readBehaviour(data);
    maxSlotsSnapshot = data.settings.parallelSlots;
    queue.refreshSlots();
    await syncConf(data);
  });

  ipcMain.handle(IPC.saveRules, async (_e, rules) => {
    const data = await updateData((d) => {
      d.rules = rules;
    });
    await syncConf(data);
  });

  ipcMain.handle(IPC.savePresets, async (_e, presets) => {
    await updateData((d) => {
      d.presets = presets;
    });
  });

  ipcMain.handle(IPC.saveAll, async (_e, payload: { settings: AppData['settings']; rules: AppData['rules']; presets: AppData['presets'] }) => {
    const data = await updateData((d) => {
      d.settings = { ...payload.settings, libraryRoot: expandHome(payload.settings.libraryRoot) };
      d.rules = payload.rules;
      d.presets = payload.presets;
    });
    accessSnapshot = data.settings.access;
    behaviourSnapshot = readBehaviour(data);
    maxSlotsSnapshot = data.settings.parallelSlots;
    queue.refreshSlots();
    await syncConf(data);
  });

  ipcMain.handle(IPC.chooseFolder, async (_e, defaultPath?: string) => {
    const res = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      defaultPath,
    });
    return res.canceled || !res.filePaths[0] ? null : res.filePaths[0];
  });

  ipcMain.handle(IPC.probeUrl, async (_e, rawUrl: unknown, network?: unknown): Promise<ProbeResponse> => {
    const url = trimUrl(rawUrl);
    if (!isHttpUrl(url)) return { ok: false, error: "That doesn't look like a web link. Paste the full address, starting with http:// or https://." };

    const bin = await getYtdlpBin();
    if (!bin) return { ok: false, error: 'yt-dlp was not found on this machine. Install it from github.com/yt-dlp/yt-dlp and relaunch yt-dlp-gui.' };
    const data = await loadData();
    return probeUrlImpl(bin, url, data.settings.libraryRoot, lookupArgs(data.settings.access, network && typeof network === 'object' ? (network as FieldState) : undefined));
  });

  ipcMain.handle(IPC.startDownload, async (_e, payload: StartDownloadPayload): Promise<QueueJob> => {
    const url = trimUrl(payload?.spec?.url);
    if (!isHttpUrl(url)) throw new Error(notALinkMessage([url]));
    const spec: DownloadSpec = { ...payload.spec, url, libraryRoot: expandHome(payload.spec.libraryRoot) };
    const dest = destFolder(spec);
    const job = queue.enqueue(spec, payload.title, payload.icon, payload.presetLabel, dest);
    if (spec.isPlaylist && spec.playlist?.mode === 'watch') {
      const data = await updateData((d) => {
        d.watchedPlaylists.push({
          id: randomUUID(), url: spec.url, title: payload.title, icon: payload.icon,
          presetLabel: payload.presetLabel, dest, spec, addedAt: Date.now(), lastCheckedAt: Date.now(),
        });
      });
      send(IPC.watchedPlaylistsUpdate, data.watchedPlaylists);
    }
    return job;
  });

  // "Check now" and the startup sweep just rerun the spec; yt-dlp's --download-archive skips what was
  // already fetched. Both reuse the playlist's pending job, see recheckWatched.
  ipcMain.handle(IPC.checkWatchedPlaylistNow, async (_e, id: string) => {
    const data = await loadData();
    const wp = data.watchedPlaylists.find((w) => w.id === id);
    if (!wp) return;
    // The user asked, so a paused run is resumed too.
    recheckWatched(wp, true);
    const next = await updateData((d) => {
      const entry = d.watchedPlaylists.find((w) => w.id === id);
      if (entry) entry.lastCheckedAt = Date.now();
    });
    send(IPC.watchedPlaylistsUpdate, next.watchedPlaylists);
  });

  ipcMain.handle(IPC.removeWatchedPlaylist, async (_e, id: string) => {
    const data = await updateData((d) => {
      d.watchedPlaylists = d.watchedPlaylists.filter((w) => w.id !== id);
    });
    send(IPC.watchedPlaylistsUpdate, data.watchedPlaylists);
  });

  ipcMain.handle(IPC.importBatch, async (_e, payload: ImportBatchPayload): Promise<QueueJob[]> => {
    // All-or-nothing, so the user can correct the list and resubmit it without queuing good lines twice.
    const urls: unknown[] = Array.isArray(payload?.urls) ? payload.urls.map(trimUrl) : [];
    const bad = urls.filter((u) => !isHttpUrl(u));
    if (bad.length) throw new Error(notALinkMessage(bad));
    const libraryRoot = expandHome(payload.libraryRoot);
    const jobs: QueueJob[] = [];
    for (const url of urls as string[]) {
      const isPlaylist = isPlaylistUrl(url);
      const spec: DownloadSpec = {
        url,
        isPlaylist,
        presetKey: payload.presetKey,
        ruleKey: payload.ruleKey,
        tokens: payload.tokens,
        extras: payload.extras,
        advanced: payload.advanced,
        fileFlags: payload.fileFlags,
        libraryRoot,
        // buildDownloadCommand's playlist branch needs spec.playlist; a batch import has no
        // per-item UI, so a playlist/channel link means all of it.
        playlist: isPlaylist ? { mode: 'all', range: '', order: 'Playlist order', folder: 'Use library rule' } : undefined,
      };
      const title = url.replace(/^https?:\/\//, '').slice(0, 60);
      const dest = destFolder(spec);
      const deferred =
        payload.startMode === 'Right away' ? undefined
        : { stage: payload.startMode === 'Overnight (00:00–07:00)' ? OVERNIGHT_STAGE : "waiting — you'll start it" };
      const job = queue.enqueue(spec, title, 'ph-link-simple', payload.presetLabel, dest, deferred);
      jobs.push(job);
    }
    // Imported while already inside the window: start now, not tomorrow night.
    startOvernightJobs();
    return jobs;
  });

  ipcMain.handle(IPC.toggleJob, (_e, id: string) => queue.togglePrimary(id));
  ipcMain.handle(IPC.removeJob, (_e, id: string) => queue.removeJob(id));
  ipcMain.handle(IPC.reorderQueueJob, (_e, id: string, toIndex: number) => queue.reorderJob(id, toIndex));
  ipcMain.handle(IPC.clearFinished, () => queue.clearFinished());
  ipcMain.handle(IPC.pauseAll, () => queue.pauseAll());
  ipcMain.handle(IPC.resumeAll, () => queue.resumeAll());
  ipcMain.handle(IPC.getQueue, () => queue.jobs);

  // dest is a folder: shell.showItemInFolder expects a file and can silently do nothing on Linux,
  // while shell.openPath opens the folder and reports failure.
  ipcMain.handle(IPC.revealJob, async (_e, id: string): Promise<boolean> => {
    const job = queue.jobs.find((j) => j.id === id);
    if (!job) return false;
    const err = await shell.openPath(expandHome(job.dest).replace(/\/+$/, ''));
    return !err;
  });
  ipcMain.handle(IPC.revealPath, async (_e, p: string): Promise<boolean> => {
    // p comes from the renderer: only open an existing folder inside the library root or a recorded
    // download folder, compared as real paths so neither a symlink nor ".." can step outside.
    if (typeof p !== 'string' || !p.trim()) return false;
    const target = await realDir(p);
    if (!target) return false;
    const data = await loadData();
    const allowed = new Set<unknown>([
      data.settings.libraryRoot,
      ...queue.jobs.map((j) => j.dest),
      ...data.history.map((h) => h?.dest),
      ...Object.values(data.archiveMeta).map((m) => m?.dest),
      ...data.watchedPlaylists.map((w) => w?.dest),
    ]);
    for (const folder of allowed) {
      if (typeof folder !== 'string' || !folder.trim()) continue;
      const root = await realDir(folder);
      if (root && isWithin(root, target)) return !(await shell.openPath(target));
    }
    return false;
  });

  ipcMain.handle(IPC.getEngines, async () => {
    const data = await loadData();
    return probeEngines(data.engineChannels, autoCheckLatest(data));
  });
  ipcMain.handle(IPC.checkEngines, async () => probeEngines((await loadData()).engineChannels, { checkLatest: true }));
  ipcMain.handle(IPC.setEngineChannel, async (_e, key: string, channel: string) => {
    const data = await updateData((d) => {
      if (Object.hasOwn(ENGINE_CHANNELS, key) && ENGINE_CHANNELS[key as keyof EngineChannels].includes(channel)) {
        d.engineChannels[key as keyof EngineChannels] = channel;
      }
    });
    return probeEngines(data.engineChannels, autoCheckLatest(data));
  });
  ipcMain.handle(IPC.updateEngine, async (_e, key: string) => {
    // Report a self-update yt-dlp refuses (e.g. one installed by a package manager) as an error.
    let error: string | undefined;
    const { engineChannels } = await loadData();
    if (key === 'ytdlp') {
      const bin = await getYtdlpBin();
      if (bin) {
        const res = await updateYtdlp(bin, engineChannels.ytdlp);
        if (!res.ok) error = res.message;
        // Re-resolve the cached binary path on the next download: the update may have replaced it,
        // or a different yt-dlp may come first on PATH.
        else ytdlpPathCache = undefined;
      }
    }
    const engines = await probeEngines(engineChannels, { checkLatest: true });
    return { engines, error };
  });

  // The config a terminal yt-dlp actually reads — the user's own one when
  // they have one somewhere else, which yt-dlp-gui then leaves alone.
  ipcMain.handle(IPC.readConf, async () => {
    const p = await effectiveConfPath();
    return { path: p, text: await readConfFile(p) };
  });
  ipcMain.handle(IPC.revealConf, async () => shell.showItemInFolder(await effectiveConfPath()));
  ipcMain.handle(IPC.editConf, async () => shell.openPath(await effectiveConfPath()));

  // Settings → About → Open-source licenses.
  ipcMain.handle(IPC.openThirdPartySource, async (_e, url: string) => {
    if (!isThirdPartySource(url)) return false;
    await shell.openExternal(url);
    return true;
  });
  // Electron's dist folder (dev) and electron-builder's package both keep it next to the executable.
  ipcMain.handle(IPC.openChromiumLicenses, async () => {
    const file = path.join(path.dirname(process.execPath), 'LICENSES.chromium.html');
    try {
      await fs.access(file);
    } catch {
      return false;
    }
    return !(await shell.openPath(file));
  });

  ipcMain.handle(IPC.getHistory, async () => (await loadData()).history);

  // History: touches only yt-dlp-gui's own download log.
  ipcMain.handle(IPC.deleteHistoryEntries, async (_e, ids: string[]) => {
    const idSet = new Set(ids);
    const data = await updateData((d) => {
      d.history = d.history.filter((h) => !idSet.has(h.id));
    });
    send(IPC.historyUpdate, data.history);
  });
  ipcMain.handle(IPC.clearHistory, async () => {
    const data = await updateData((d) => {
      d.history = [];
    });
    send(IPC.historyUpdate, data.history);
  });

  // Archive: touches only archive.txt, yt-dlp's own dedup file.
  ipcMain.handle(IPC.getArchiveCount, async () => {
    const data = await loadData();
    return countArchiveIds(data.settings.libraryRoot);
  });
  ipcMain.handle(IPC.listArchiveEntries, async () => {
    const data = await loadData();
    return listArchiveEntries(data.settings.libraryRoot);
  });
  ipcMain.handle(IPC.getArchiveMeta, async () => (await loadData()).archiveMeta);
  ipcMain.handle(IPC.removeArchiveIds, async (_e, ids: string[]) => {
    const data = await loadData();
    const removed = await removeIdsFromArchive(data.settings.libraryRoot, ids);
    if (removed) {
      const idSet = new Set(ids);
      const next = await updateData((d) => {
        for (const id of idSet) delete d.archiveMeta[id];
      });
      send(IPC.archiveCountUpdate, await countArchiveIds(data.settings.libraryRoot));
      send(IPC.archiveMetaUpdate, next.archiveMeta);
    }
    return { removed };
  });
  ipcMain.handle(IPC.clearArchive, async () => {
    const data = await loadData();
    await clearArchiveFile(data.settings.libraryRoot);
    const next = await updateData((d) => {
      d.archiveMeta = {};
    });
    send(IPC.archiveCountUpdate, 0);
    send(IPC.archiveMetaUpdate, next.archiveMeta);
  });

  ipcMain.handle(IPC.downloadAgain, async (_e, id: string): Promise<QueueJob | null> => {
    const data = await loadData();
    const entry = data.history.find((h) => h.id === id);
    if (!entry) return null;
    const sourceUrl = trimUrl(entry.sourceUrl);
    if (!isHttpUrl(sourceUrl)) throw new Error(notALinkMessage([sourceUrl]));
    // The preset/rule it was downloaded with when the entry recorded them
    // (and they still exist), otherwise whatever is active now.
    const preset =
      data.presets.find((p) => p.key === entry.presetKey) ??
      data.presets.find((p) => p.key === data.settings.activePreset) ??
      data.presets[0];
    const rule =
      data.rules.find((r) => r.key === entry.ruleKey) ?? data.rules.find((r) => r.key === preset.ruleKey) ?? data.rules[0];
    const isPlaylist = isPlaylistUrl(sourceUrl);
    const spec: DownloadSpec = {
      url: sourceUrl,
      isPlaylist,
      presetKey: preset.key,
      ruleKey: rule.key,
      tokens: rule.tokens,
      extras: preset.extras,
      advanced: preset.advanced,
      // A single video is fetched fresh; a playlist keeps the archive so only missing items download.
      fileFlags: isPlaylist ? data.settings.fileFlags : { ...data.settings.fileFlags, archive: false, nooverwrite: false },
      libraryRoot: data.settings.libraryRoot,
      videoId: entry.videoId,
    };
    const dest = destFolder(spec);
    return queue.enqueue(spec, entry.title, preset.icon, preset.label, dest);
  });

  ipcMain.handle(IPC.copyText, (_e, text: string) => clipboard.writeText(text));

  ipcMain.handle(IPC.exportPresetsAndRules, async (): Promise<boolean> => {
    const data = await loadData();
    const res = await dialog.showSaveDialog(win, {
      title: 'Export presets & library rules',
      defaultPath: 'yt-dlp-gui-config.json',
      filters: [{ name: 'yt-dlp-gui config', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    await fs.writeFile(res.filePath, JSON.stringify({ rules: data.rules, presets: data.presets }, null, 2), 'utf8');
    return true;
  });
  ipcMain.handle(IPC.importPresetsAndRules, async (): Promise<ImportConfigResponse> => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Import presets & library rules',
      properties: ['openFile'],
      filters: [{ name: 'yt-dlp-gui config', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false };
    try {
      // Validated and migrated here: the renderer applies what comes back
      // as-is, and a malformed preset or rule there blanks the window.
      return normalizeImportedConfig(JSON.parse(await fs.readFile(res.filePaths[0], 'utf8')));
    } catch (e) {
      return { ok: false, error: "Couldn't read that file: " + (e instanceof Error ? e.message : String(e)) };
    }
  });

  // Window controls for TitleBar.tsx on Linux/Windows, where the window is frameless (see main.ts).
  ipcMain.handle(IPC.windowMinimize, () => win.minimize());
  ipcMain.handle(IPC.windowToggleMaximize, () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
  ipcMain.handle(IPC.windowClose, () => win.close());
  ipcMain.handle(IPC.windowIsMaximized, () => win.isMaximized());
  win.on('maximize', () => send(IPC.windowMaximizedChange, true));
  win.on('unmaximize', () => send(IPC.windowMaximizedChange, false));

  // Sync the yt-dlp config on launch (only if it's ours, see writeConfFile). Launch is also the only
  // time watched playlists recheck on their own, at most once per WATCH_RECHECK_INTERVAL_MS.
  void loadData().then(async (data) => {
    accessSnapshot = data.settings.access;
    behaviourSnapshot = readBehaviour(data);
    maxSlotsSnapshot = data.settings.parallelSlots;
    // Restore jobs left wait/paused/err (never `run`, see persistNow()) before anything touches the
    // queue. The renderer may briefly see an empty queue until the resulting update arrives.
    queue.restore(data.queue);
    startOvernightJobs();
    const due = data.watchedPlaylists.filter(
      (w) => w.lastCheckedAt === null || Date.now() - w.lastCheckedAt > WATCH_RECHECK_INTERVAL_MS,
    );
    // A restored job for the same playlist is reused rather than doubled (see recheckWatched).
    // Only a playlist that actually runs counts as checked.
    const checkedIds = new Set(due.filter((wp) => recheckWatched(wp, false)).map((w) => w.id));
    if (checkedIds.size) {
      const next = await updateData((d) => {
        for (const w of d.watchedPlaylists) if (checkedIds.has(w.id)) w.lastCheckedAt = Date.now();
      });
      send(IPC.watchedPlaylistsUpdate, next.watchedPlaylists);
    }
    return syncConf(data);
  });
}
