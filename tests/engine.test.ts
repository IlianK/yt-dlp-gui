// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';

// Stub node:child_process so these tests exercise only engine.ts's message handling, never a real binary.
const { spawnMock, findBinaryMock } = vi.hoisted(() => ({ spawnMock: vi.fn(), findBinaryMock: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: spawnMock }));
vi.mock('../electron/paths', () => ({ findBinary: findBinaryMock }));

import { updateYtdlp, probeEngines, latestReleaseUrl, normalizeEngineChannels } from '../electron/engine';

function fakeProcess({ stdout = '', stderr = '', code = 0 }: { stdout?: string; stderr?: string; code?: number }) {
  const proc = new EventEmitter() as EventEmitter & { stdout: EventEmitter; stderr: EventEmitter };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  // Deferred so run()'s data/close listeners, attached right after spawn() returns, are in place.
  queueMicrotask(() => {
    if (stdout) proc.stdout.emit('data', Buffer.from(stdout));
    if (stderr) proc.stderr.emit('data', Buffer.from(stderr));
    proc.emit('close', code);
  });
  return proc;
}

beforeEach(() => {
  spawnMock.mockReset();
  findBinaryMock.mockReset();
  vi.unstubAllGlobals();
});

describe('updateYtdlp', () => {
  // The caller adds its own "Couldn't update yt-dlp: " label, so yt-dlp's prefix would double it.
  it('strips yt-dlp\'s own "ERROR: " prefix from a failure message', async () => {
    spawnMock
      .mockImplementationOnce(() => fakeProcess({ stderr: 'ERROR: As yt-dlp has been installed via apt, you should use that to update.', code: 100 }))
      .mockImplementationOnce(() => fakeProcess({ stdout: '2024.04.09', code: 0 }));
    const res = await updateYtdlp('/usr/bin/yt-dlp', 'stable');
    expect(res.ok).toBe(false);
    expect(res.message).toBe('As yt-dlp has been installed via apt, you should use that to update.');
    expect(res.version).toBe('2024.04.09');
  });

  it('reports success with yt-dlp\'s own stdout message and the freshly re-checked version', async () => {
    spawnMock
      .mockImplementationOnce(() => fakeProcess({ stdout: 'Updated yt-dlp to stable@2026.08.19', code: 0 }))
      .mockImplementationOnce(() => fakeProcess({ stdout: '2026.08.19', code: 0 }));
    const res = await updateYtdlp('/usr/bin/yt-dlp', 'stable');
    expect(res.ok).toBe(true);
    expect(res.message).toBe('Updated yt-dlp to stable@2026.08.19');
    expect(res.version).toBe('2026.08.19');
  });

  it('falls back to a generic message when a failure produces no output at all', async () => {
    spawnMock.mockImplementationOnce(() => fakeProcess({ code: 1 })).mockImplementationOnce(() => fakeProcess({ stdout: '2024.04.09', code: 0 }));
    const res = await updateYtdlp('/usr/bin/yt-dlp', 'stable');
    expect(res.ok).toBe(false);
    expect(res.message).toBe('Update failed.');
  });

  it('uses --update-to for a non-stable channel instead of -U', async () => {
    spawnMock.mockImplementationOnce(() => fakeProcess({ stdout: 'ok', code: 0 })).mockImplementationOnce(() => fakeProcess({ stdout: 'v', code: 0 }));
    await updateYtdlp('/usr/bin/yt-dlp', 'nightly');
    expect(spawnMock).toHaveBeenNthCalledWith(1, '/usr/bin/yt-dlp', ['--update-to', 'nightly']);
  });
});

describe('latest-version lookup', () => {
  // Nightly/master builds are released from their own repositories; yt-dlp/yt-dlp has no
  // "nightly" tag, and a 404 must not read as "up to date".
  it('asks the repository that actually publishes each channel', () => {
    expect(latestReleaseUrl('stable')).toBe('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest');
    expect(latestReleaseUrl('nightly')).toBe('https://api.github.com/repos/yt-dlp/yt-dlp-nightly-builds/releases/latest');
    expect(latestReleaseUrl('master')).toBe('https://api.github.com/repos/yt-dlp/yt-dlp-master-builds/releases/latest');
  });

  function stubInstalled(version: string) {
    findBinaryMock.mockImplementation(async (bin: string) => (bin === 'yt-dlp' ? '/usr/bin/yt-dlp' : null));
    spawnMock.mockImplementation(() => fakeProcess({ stdout: version, code: 0 }));
  }

  it('compares a nightly install against the latest nightly build', async () => {
    stubInstalled('2026.12.01.232801');
    const fetchMock = vi.fn(async (_url: string) => ({ ok: true, json: async () => ({ tag_name: '2026.12.10.232755' }) }));
    vi.stubGlobal('fetch', fetchMock);
    const [ytdlp] = await probeEngines({ ytdlp: 'nightly', ffmpeg: 'system', app: 'stable' });
    expect(fetchMock.mock.calls[0][0]).toContain('yt-dlp-nightly-builds');
    expect(ytdlp.state).toBe('outdated');
    expect(ytdlp.latest).toBe('2026.12.10.232755');
    expect(ytdlp.channel).toBe('nightly');
  });

  it('never contacts GitHub when automatic checks are off', async () => {
    stubInstalled('2026.08.19');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const [ytdlp] = await probeEngines({ ytdlp: 'stable', ffmpeg: 'system', app: 'stable' }, { checkLatest: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ytdlp.version).toBe('2026.08.19');
  });
});

describe('normalizeEngineChannels', () => {
  it('keeps known channels and drops anything else back to its default', () => {
    expect(normalizeEngineChannels({ ytdlp: 'nightly', ffmpeg: 'system', app: 'beta' })).toEqual({ ytdlp: 'nightly', ffmpeg: 'system', app: 'beta' });
    expect(normalizeEngineChannels({ ytdlp: '--exec=rm', app: 42 })).toEqual({ ytdlp: 'stable', ffmpeg: 'system', app: 'stable' });
    expect(normalizeEngineChannels(undefined)).toEqual({ ytdlp: 'stable', ffmpeg: 'system', app: 'stable' });
  });
});
