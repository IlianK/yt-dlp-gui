// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';

// Handlers run against an in-memory AppData, a stubbed Electron and the real QueueManager; only
// spawnDownload and the lookups that would run yt-dlp are stubbed.
const h = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  data: null as unknown,
}));
const mocks = vi.hoisted(() => ({
  openPath: vi.fn(async (_p: string) => ''),
  spawnDownload: vi.fn(),
  probeUrl: vi.fn(),
  probeEngines: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  writeConfFile: vi.fn(async (..._args: unknown[]) => true),
}));

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => unknown) => h.handlers.set(channel, fn) },
  shell: { openPath: mocks.openPath, showItemInFolder: vi.fn() },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  clipboard: { writeText: vi.fn() },
  Notification: class { show() {} },
  powerSaveBlocker: { start: () => 1, stop: () => {} },
  BrowserWindow: class {},
  app: {},
}));
vi.mock('../electron/store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../electron/store')>()),
  loadData: async () => h.data,
  updateData: async (mutate: (d: unknown) => void) => {
    mutate(h.data);
    return h.data;
  },
}));
vi.mock('../electron/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../electron/paths')>()),
  findBinary: async () => '/usr/bin/yt-dlp',
}));
vi.mock('../electron/ytdlpBin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../electron/ytdlpBin')>()),
  spawnDownload: mocks.spawnDownload,
  probeUrl: mocks.probeUrl,
  countArchiveIds: async () => 0,
}));
vi.mock('../electron/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../electron/engine')>()),
  probeEngines: mocks.probeEngines,
}));
vi.mock('../electron/conf', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../electron/conf')>()),
  writeConfFile: mocks.writeConfFile,
}));

import { registerIpc, isHttpUrl, isWithin, inOvernightWindow, OVERNIGHT_STAGE } from '../electron/ipc';
import { IPC } from '@shared/ipc';
import type { ImportBatchPayload } from '@shared/ipc';
import { builtinPresets, builtinRules } from '@shared/defaults';
import type { AppData, DownloadSpec, PersistedQueueJob, QueueJob } from '@shared/types';

const preset = builtinPresets().find((p) => p.key === 'music')!;
const rule = builtinRules().find((r) => r.key === preset.ruleKey)!;
// nooverwrite off keeps start() off the preseed/predictFilename paths, which
// would run a real yt-dlp.
const FLAGS = { archive: true, restrict: false, nooverwrite: false, continueDl: true, partfolder: false };

function makeData(over: Partial<AppData> = {}): AppData {
  return {
    settings: {
      libraryRoot: '/nonexistent/yt-dlp-gui', access: {}, behaviour: [], autoUpdate: 'On launch', updatePolicy: 'Ask me first',
      fileFlags: { ...FLAGS }, activePreset: 'music', parallelSlots: 3,
    },
    rules: builtinRules(),
    presets: builtinPresets(),
    history: [],
    archiveMeta: {},
    watchedPlaylists: [],
    queue: [],
    engineChannels: { ytdlp: 'stable', ffmpeg: 'system', app: 'stable' },
    ...over,
  };
}

function specFor(over: Partial<DownloadSpec> = {}): DownloadSpec {
  return {
    url: 'https://www.youtube.com/playlist?list=PL1', isPlaylist: true, presetKey: preset.key, ruleKey: rule.key, tokens: rule.tokens,
    extras: preset.extras, advanced: preset.advanced, fileFlags: { ...FLAGS }, libraryRoot: '/nonexistent/yt-dlp-gui',
    playlist: { mode: 'watch', range: '', order: 'Playlist order', folder: 'Use library rule' },
    ...over,
  };
}

function batch(urls: string[], over: Partial<ImportBatchPayload> = {}): ImportBatchPayload {
  return {
    urls, presetKey: preset.key, presetLabel: preset.label, presetIcon: preset.icon, ruleKey: rule.key, tokens: rule.tokens,
    libraryRoot: '/nonexistent/yt-dlp-gui', startMode: 'Right away', extras: preset.extras, advanced: preset.advanced, fileFlags: { ...FLAGS },
    ...over,
  };
}

const wins: EventEmitter[] = [];

/** Registers the handlers against `data` and waits for the startup block
 *  (queue restore, watched-playlist sweep, config sync) to finish. */
async function setup(data: AppData) {
  h.handlers.clear();
  h.data = data;
  mocks.writeConfFile.mockClear();
  const win = Object.assign(new EventEmitter(), { isDestroyed: () => false, webContents: { send: vi.fn() } });
  wins.push(win);
  registerIpc(win as never);
  await vi.waitFor(() => expect(mocks.writeConfFile).toHaveBeenCalled());
  return (channel: string, ...args: unknown[]) => h.handlers.get(channel)!({}, ...args) as Promise<any>;
}

function queueOf(call: Awaited<ReturnType<typeof setup>>) {
  return call(IPC.getQueue) as unknown as QueueJob[];
}

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockClear();
  mocks.spawnDownload.mockImplementation(() => ({ proc: new EventEmitter() as unknown as ChildProcess }));
});

afterEach(() => {
  // clears each registerIpc's overnight interval
  for (const w of wins.splice(0)) w.emit('closed');
  vi.useRealTimers();
});

describe('URL inputs never reach yt-dlp unless they are http(s) links', () => {
  it('isHttpUrl', () => {
    expect(isHttpUrl('https://www.youtube.com/watch?v=abc')).toBe(true);
    expect(isHttpUrl('http://example.com/v')).toBe(true);
    for (const bad of ['--config-locations=/tmp/evil.conf', '-o/etc/x', 'ftp://x/y', 'file:///etc/passwd', 'youtube.com/watch?v=abc', ' https://x.test/', 'https://', 42, undefined]) {
      expect(isHttpUrl(bad)).toBe(false);
    }
  });

  it('probeUrl answers with an error instead of running yt-dlp', async () => {
    const call = await setup(makeData());
    const res = await call(IPC.probeUrl, '--exec=touch /tmp/pwned');
    expect(res.ok).toBe(false);
    expect(mocks.probeUrl).not.toHaveBeenCalled();
  });

  it('startDownload refuses it and queues nothing', async () => {
    const call = await setup(makeData());
    await expect(call(IPC.startDownload, { spec: specFor({ url: '--config-locations=/tmp/evil.conf' }), title: 't', icon: 'i', presetLabel: 'p' })).rejects.toThrow(/http/);
    expect(queueOf(call)).toHaveLength(0);
  });

  it('importBatch refuses the whole list if any line is not a link, so nothing is queued twice on a resubmit', async () => {
    const call = await setup(makeData());
    await expect(call(IPC.importBatch, batch(['https://x.test/a', '--exec=rm -rf ~', 'https://x.test/b']))).rejects.toThrow(/--exec/);
    expect(queueOf(call)).toHaveLength(0);
    const jobs = await call(IPC.importBatch, batch(['https://x.test/a', 'https://x.test/b']));
    expect(jobs).toHaveLength(2);
  });
});

describe('a pasted link with whitespace around it', () => {
  // The URL field is sent as typed; yt-dlp strips it itself, so the main
  // process does too, rather than refusing the link.
  it('is trimmed, not refused, by every handler that takes a link — and "-" still never gets through', async () => {
    const call = await setup(makeData({
      history: [{ id: 'h1', when: 0, title: 'Clip', kind: 'Video', dest: '/x/', size: '—', sourceUrl: ' https://x.test/h\n', videoId: 'h' }],
    }));

    await call(IPC.probeUrl, '  https://x.test/p \n');
    expect(mocks.probeUrl.mock.calls[0][1]).toBe('https://x.test/p');

    const single: QueueJob = await call(IPC.startDownload, { spec: specFor({ url: ' https://x.test/v\t', isPlaylist: false, playlist: undefined }), title: 't', icon: 'i', presetLabel: 'p' });
    expect(single.url).toBe('https://x.test/v');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    expect((mocks.spawnDownload.mock.calls[0][1] as string[]).at(-1)).toBe('https://x.test/v');

    await call(IPC.startDownload, { spec: specFor({ url: ' https://www.youtube.com/playlist?list=PL2 ' }), title: 'PL', icon: 'i', presetLabel: 'p' });
    const watched = (h.data as AppData).watchedPlaylists[0];
    expect([watched.url, watched.spec.url]).toEqual(['https://www.youtube.com/playlist?list=PL2', 'https://www.youtube.com/playlist?list=PL2']);

    const imported: QueueJob[] = await call(IPC.importBatch, batch([' https://x.test/a ']));
    expect(imported[0].url).toBe('https://x.test/a');

    const again: QueueJob = await call(IPC.downloadAgain, 'h1');
    expect(again.url).toBe('https://x.test/h');

    await expect(call(IPC.startDownload, { spec: specFor({ url: '  --exec=touch /tmp/x' }), title: 't', icon: 'i', presetLabel: 'p' })).rejects.toThrow(/http/);
    expect((await call(IPC.probeUrl, ' -o/etc/x')).ok).toBe(false);
    expect(mocks.probeUrl).toHaveBeenCalledTimes(1);
  });
});

describe('library root "~"', () => {
  it('is expanded when settings are saved and when a download is queued', async () => {
    const call = await setup(makeData());
    const data = h.data as AppData;
    await call(IPC.saveAll, { settings: { ...data.settings, libraryRoot: '~/Media' }, rules: data.rules, presets: data.presets });
    expect(data.settings.libraryRoot).toBe(os.homedir() + '/Media');
    const job = await call(IPC.startDownload, { spec: specFor({ isPlaylist: false, playlist: undefined, libraryRoot: '~/Media' }), title: 't', icon: 'i', presetLabel: 'p' });
    expect(job.dest.startsWith(os.homedir() + '/Media/')).toBe(true);
  });
});

describe('Download again', () => {
  it("re-downloads with the entry's own preset, archive off and overwrites forced", async () => {
    const video = builtinPresets().find((p) => p.key === 'video')!;
    const call = await setup(
      makeData({
        history: [{ id: 'h1', when: 0, title: 'Clip', kind: 'Video', dest: '/x/', size: '—', sourceUrl: 'https://www.youtube.com/watch?v=abc', videoId: 'abc', presetKey: 'video', ruleKey: video.ruleKey }],
      }),
    );
    const job: QueueJob = await call(IPC.downloadAgain, 'h1');
    expect(job.presetLabel).toBe(video.label);
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    const argv = mocks.spawnDownload.mock.calls[0][1] as string[];
    expect(argv).not.toContain('--download-archive');
    expect(argv).toContain('--force-overwrites');
  });
});

describe('watched playlists', () => {
  const wp = (over = {}) => ({ id: 'w1', url: specFor().url, title: 'PL', icon: 'ph-queue', presetLabel: 'Music', dest: '/x/', spec: specFor(), addedAt: 0, lastCheckedAt: 0, ...over });
  const restoredJob = (status: QueueJob['status'], over: Partial<QueueJob> = {}): PersistedQueueJob => ({
    job: { id: 'j1', url: specFor().url, title: 'PL', icon: 'i', status, pct: 0, speedMBs: 0, etaSeconds: 0, dest: '/x/', stage: status === 'wait' ? 'queued' : status, fragments: '', presetLabel: 'Music', createdAt: 0, rawLog: [], archivedItems: [], ...over },
    spec: specFor(),
  });
  const lastChecked = () => (h.data as AppData).watchedPlaylists[0].lastCheckedAt;

  it('the startup sweep does not add a second job next to a restored one for the same playlist', async () => {
    const call = await setup(makeData({ queue: [restoredJob('wait')], watchedPlaylists: [wp()] }));
    expect(queueOf(call).map((j) => j.id)).toEqual(['j1']);
    expect(lastChecked()).toBeGreaterThan(0);
  });

  it('the startup sweep retries a failed run of a due playlist in place: not left failed, not doubled', async () => {
    // e.g. one private video in the playlist failed the whole run
    const call = await setup(makeData({ queue: [restoredJob('err', { error: 'Private video' })], watchedPlaylists: [wp()] }));
    expect(queueOf(call).map((j) => j.id)).toEqual(['j1']);
    expect(['wait', 'run']).toContain(queueOf(call)[0].status);
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    expect(lastChecked()).toBeGreaterThan(0);
  });

  it('the startup sweep leaves a paused run paused, and does not count it as checked', async () => {
    const call = await setup(makeData({ queue: [restoredJob('paused')], watchedPlaylists: [wp()] }));
    expect(queueOf(call).map((j) => [j.id, j.status])).toEqual([['j1', 'paused']]);
    expect(lastChecked()).toBe(0);
    expect(mocks.spawnDownload).not.toHaveBeenCalled();
  });

  for (const status of ['err', 'paused'] as const) {
    it(`"Check now" ${status === 'err' ? 'retries a failed' : 'resumes a paused'} run in place`, async () => {
      const call = await setup(makeData({ queue: [restoredJob(status)], watchedPlaylists: [wp({ lastCheckedAt: Date.now() - 1000 })] }));
      expect(queueOf(call)[0].status).toBe(status); // not due, so the sweep left it
      const before = lastChecked()!;
      await call(IPC.checkWatchedPlaylistNow, 'w1');
      expect(queueOf(call).map((j) => j.id)).toEqual(['j1']);
      expect(['wait', 'run']).toContain(queueOf(call)[0].status);
      await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
      expect(lastChecked()).toBeGreaterThan(before);
    });
  }

  it('"Check now" while the last run is still going only records the check', async () => {
    const call = await setup(makeData({ watchedPlaylists: [wp({ lastCheckedAt: Date.now() })] }));
    await call(IPC.checkWatchedPlaylistNow, 'w1');
    expect(queueOf(call)).toHaveLength(1);
    const before = (h.data as AppData).watchedPlaylists[0].lastCheckedAt!;
    await new Promise((r) => setTimeout(r, 5));
    await call(IPC.checkWatchedPlaylistNow, 'w1');
    expect(queueOf(call)).toHaveLength(1);
    expect((h.data as AppData).watchedPlaylists[0].lastCheckedAt).toBeGreaterThan(before);
  });
});

describe('overnight batch start', () => {
  it('inOvernightWindow is local 00:00–06:59', () => {
    expect(inOvernightWindow(new Date(2026, 0, 1, 0, 0))).toBe(true);
    expect(inOvernightWindow(new Date(2026, 0, 1, 6, 59))).toBe(true);
    expect(inOvernightWindow(new Date(2026, 0, 1, 7, 0))).toBe(false);
    expect(inOvernightWindow(new Date(2026, 0, 1, 23, 59))).toBe(false);
  });

  it('starts an overnight import once the clock enters the window', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date(2026, 0, 1, 22, 0));
    const call = await setup(makeData());
    await call(IPC.importBatch, batch(['https://x.test/a', 'https://x.test/b'], { startMode: 'Overnight (00:00–07:00)' }));
    expect(queueOf(call).map((j) => [j.status, j.stage])).toEqual([['paused', OVERNIGHT_STAGE], ['paused', OVERNIGHT_STAGE]]);

    vi.advanceTimersByTime(60 * 60 * 1000); // 23:00 — still outside
    expect(queueOf(call).every((j) => j.status === 'paused')).toBe(true);

    vi.setSystemTime(new Date(2026, 0, 2, 0, 30));
    vi.advanceTimersByTime(60 * 1000);
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(2));
  });

  it('starts restored overnight jobs right away when the app is launched inside the window', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date(2026, 0, 2, 3, 0));
    const restored: PersistedQueueJob = {
      job: { id: 'j1', url: 'https://x.test/a', title: 'a', icon: 'i', status: 'paused', pct: 0, speedMBs: 0, etaSeconds: 0, dest: '/x/', stage: OVERNIGHT_STAGE, fragments: '', presetLabel: 'Music', createdAt: 0, rawLog: [], archivedItems: [] },
      spec: specFor({ url: 'https://x.test/a', isPlaylist: false, playlist: undefined }),
    };
    await setup(makeData({ queue: [restored] }));
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
  });

  it('leaves a job the user paused themselves alone', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date(2026, 0, 2, 3, 0));
    const call = await setup(makeData());
    await call(IPC.importBatch, batch(['https://x.test/a'], { startMode: "Paused — I'll start it" }));
    vi.advanceTimersByTime(60 * 1000);
    expect(queueOf(call)[0].status).toBe('paused');
  });
});

describe('engine channel', () => {
  it('is saved, ignores unknown channels, and the launch probe skips GitHub when checks are off', async () => {
    const data = makeData();
    data.settings.autoUpdate = "Never — I'll do it";
    const call = await setup(data);
    await call(IPC.setEngineChannel, 'ytdlp', 'nightly');
    await call(IPC.setEngineChannel, 'ytdlp', '--exec=rm');
    expect(data.engineChannels.ytdlp).toBe('nightly');
    await call(IPC.getEngines);
    expect(mocks.probeEngines).toHaveBeenLastCalledWith({ ytdlp: 'nightly', ffmpeg: 'system', app: 'stable' }, { checkLatest: false });
    await call(IPC.checkEngines);
    expect(mocks.probeEngines).toHaveBeenLastCalledWith({ ytdlp: 'nightly', ffmpeg: 'system', app: 'stable' }, { checkLatest: true });
  });
});

describe('revealPath', () => {
  it('isWithin', () => {
    expect(isWithin('/a/b', '/a/b')).toBe(true);
    expect(isWithin('/a/b', '/a/b/c')).toBe(true);
    expect(isWithin('/a/b', '/a/b/..c')).toBe(true);
    expect(isWithin('/a/b', '/a/bc')).toBe(false);
    expect(isWithin('/a/b', '/a')).toBe(false);
  });

  let dir: string;
  beforeEach(async () => {
    dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'yt-dlp-gui-reveal-')));
    for (const d of ['lib/Video', 'old/Video', 'old/Other', 'meta/Music', 'outside']) await fs.mkdir(path.join(dir, d), { recursive: true });
    await fs.writeFile(path.join(dir, 'lib/Video/clip.mp4'), 'x');
    await fs.symlink(path.join(dir, 'outside'), path.join(dir, 'lib/escape'));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  async function reveal(p: string) {
    const call = await setup(
      makeData({
        settings: { ...makeData().settings, libraryRoot: path.join(dir, 'lib') },
        // recorded under a previous library root
        history: [{ id: 'h1', when: 0, title: 't', kind: 'Video', dest: path.join(dir, 'old/Video') + '/', size: '—', sourceUrl: 'https://x.test/a' }],
        archiveMeta: { abc: { videoId: 'abc', title: 't', kind: 'Audio', dest: path.join(dir, 'meta/Music') + '/', sourceUrl: 'https://x.test/b', addedAt: 0 } },
      }),
    );
    return call(IPC.revealPath, p);
  }

  it('opens folders in the current library root and folders the app recorded downloads going to', async () => {
    expect(await reveal(path.join(dir, 'lib/Video') + '/')).toBe(true);
    expect(await reveal(path.join(dir, 'old/Video') + '/')).toBe(true);
    expect(await reveal(path.join(dir, 'meta/Music'))).toBe(true);
    expect(mocks.openPath).toHaveBeenLastCalledWith(path.join(dir, 'meta/Music'));
  });

  it('refuses anything else, including via a symlink, "..", or a file', async () => {
    expect(await reveal(path.join(dir, 'outside'))).toBe(false);
    expect(await reveal(path.join(dir, 'old'))).toBe(false);
    expect(await reveal(path.join(dir, 'old/Other'))).toBe(false);
    expect(await reveal(path.join(dir, 'lib/escape'))).toBe(false);
    expect(await reveal(path.join(dir, 'lib') + '/../outside')).toBe(false);
    expect(await reveal(path.join(dir, 'lib/Video/clip.mp4'))).toBe(false);
    expect(await reveal('')).toBe(false);
    expect(mocks.openPath).not.toHaveBeenCalled();
  });
});
