// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';

// Stub spawnDownload so these tests exercise only the queue's own bookkeeping, never a real process.
const { spawnDownloadMock } = vi.hoisted(() => ({ spawnDownloadMock: vi.fn() }));
vi.mock('../electron/ytdlpBin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../electron/ytdlpBin')>();
  return { ...actual, spawnDownload: spawnDownloadMock };
});

import { QueueManager } from '../electron/queue';
import { builtinPresets, builtinRules } from '@shared/defaults';
import type { DownloadSpec, PersistedQueueJob } from '@shared/types';

const preset = builtinPresets().find((p) => p.key === 'music')!;
const rule = builtinRules().find((r) => r.key === preset.ruleKey)!;

function specFor(overrides: Partial<DownloadSpec> = {}): DownloadSpec {
  return {
    url: 'https://www.youtube.com/watch?v=abc123',
    isPlaylist: false,
    presetKey: preset.key,
    ruleKey: rule.key,
    tokens: rule.tokens,
    extras: preset.extras,
    advanced: preset.advanced,
    // nooverwrite off, so start() goes straight to spawnDownload and skips the pre-seed paths.
    fileFlags: { archive: true, restrict: false, nooverwrite: false, continueDl: true, partfolder: false },
    libraryRoot: '/home/user/yt-dlp-gui',
    videoId: 'abc123',
    ...overrides,
  };
}

// A short stand-in for the 800ms DEFAULT_PERSIST_DEBOUNCE_MS, passed as the constructor's last arg.
const TEST_PERSIST_DEBOUNCE_MS = 15;

function newQueue(maxSlots = 3, persistQueue: (entries: PersistedQueueJob[]) => void = () => {}) {
  return new QueueManager(
    async () => '/usr/bin/yt-dlp',
    () => ({}),
    () => {},
    () => maxSlots,
    persistQueue,
    TEST_PERSIST_DEBOUNCE_MS,
  );
}

beforeEach(() => {
  spawnDownloadMock.mockReset();
  spawnDownloadMock.mockImplementation(() => ({ proc: new EventEmitter() as unknown as ChildProcess }));
});

describe('QueueManager.enqueue', () => {
  it('starts a normal job right away', async () => {
    const qm = newQueue();
    // enqueue()'s pump() flips the job to `run` synchronously, before enqueue() returns.
    const job = qm.enqueue(specFor(), 'Some Song', 'ph-music', 'Music', '/home/user/yt-dlp-gui/Music/');
    expect(job.status).toBe('run');
    await vi.waitFor(() => expect(spawnDownloadMock).toHaveBeenCalledTimes(1));
    expect(qm.jobs[0].status).toBe('run');
  });

  // Because enqueue() starts jobs synchronously, a caller can't pause one afterwards; a deferred
  // job must never reach spawnDownload.
  it('a job created with `deferred` is never started, even once pump() settles', async () => {
    const qm = newQueue();
    const job = qm.enqueue(specFor(), 'Some Song', 'ph-link-simple', 'Music', '/home/user/yt-dlp-gui/Music/', {
      stage: 'waiting — overnight window',
    });
    expect(job.status).toBe('paused');
    expect(job.stage).toBe('waiting — overnight window');
    // Give every pending microtask/await inside pump()/start() a chance to run.
    await new Promise((r) => setTimeout(r, 20));
    expect(spawnDownloadMock).not.toHaveBeenCalled();
    expect(qm.jobs[0].status).toBe('paused');
  });

  it('a deferred job does not block a "right away" job queued alongside it', async () => {
    const qm = newQueue();
    qm.enqueue(specFor({ url: 'https://www.youtube.com/watch?v=deferred' }), 'Deferred', 'ph-link-simple', 'Music', '/d/', {
      stage: "waiting — you'll start it",
    });
    const rightAway = qm.enqueue(specFor({ url: 'https://www.youtube.com/watch?v=now' }), 'Now', 'ph-link-simple', 'Music', '/n/');

    await vi.waitFor(() => expect(spawnDownloadMock).toHaveBeenCalledTimes(1));
    expect(qm.jobs.find((j) => j.id === rightAway.id)?.status).toBe('run');
    expect(qm.jobs.find((j) => j.url.includes('deferred'))?.status).toBe('paused');
  });
});

describe('QueueManager.removeJob', () => {
  // start() awaits getBin() before spawning; removeJob() or a pause in that window must not
  // leave an untracked yt-dlp running.
  it('does not spawn yt-dlp for a job removed while it was still starting', async () => {
    let resolveBin!: (v: string | null) => void;
    const getBin = (): Promise<string | null> => new Promise((resolve) => { resolveBin = resolve; });
    const qm = new QueueManager(getBin, () => ({}), () => {}, () => 3, () => {}, TEST_PERSIST_DEBOUNCE_MS);
    const job = qm.enqueue(specFor(), 'Some Song', 'ph-music', 'Music', '/home/user/yt-dlp-gui/Music/');
    expect(job.status).toBe('run'); // already claimed its slot synchronously

    qm.removeJob(job.id);
    expect(qm.jobs).toHaveLength(0);

    resolveBin('/usr/bin/yt-dlp'); // let the in-flight start() continue past its first await
    await new Promise((r) => setTimeout(r, 20));
    expect(spawnDownloadMock).not.toHaveBeenCalled();
  });

  it('does not spawn yt-dlp for a job paused (not removed) while it was still starting', async () => {
    let resolveBin!: (v: string | null) => void;
    const getBin = (): Promise<string | null> => new Promise((resolve) => { resolveBin = resolve; });
    const qm = new QueueManager(getBin, () => ({}), () => {}, () => 3, () => {}, TEST_PERSIST_DEBOUNCE_MS);
    const job = qm.enqueue(specFor(), 'Some Song', 'ph-music', 'Music', '/home/user/yt-dlp-gui/Music/');
    expect(job.status).toBe('run');

    qm.togglePrimary(job.id); // pauses it — no proc exists yet, so the kill() inside is a no-op
    expect(qm.jobs[0].status).toBe('paused');

    resolveBin('/usr/bin/yt-dlp');
    await new Promise((r) => setTimeout(r, 20));
    expect(spawnDownloadMock).not.toHaveBeenCalled();
    expect(qm.jobs[0].status).toBe('paused');
  });
});

describe('QueueManager.reorderJob', () => {
  // `deferred` keeps every job `paused`, so only array order is under test.
  function queueThree(qm: QueueManager) {
    const a = qm.enqueue(specFor({ url: 'https://www.youtube.com/watch?v=a' }), 'A', 'ph-link-simple', 'Music', '/a/', { stage: 'waiting' });
    const b = qm.enqueue(specFor({ url: 'https://www.youtube.com/watch?v=b' }), 'B', 'ph-link-simple', 'Music', '/b/', { stage: 'waiting' });
    const c = qm.enqueue(specFor({ url: 'https://www.youtube.com/watch?v=c' }), 'C', 'ph-link-simple', 'Music', '/c/', { stage: 'waiting' });
    return { a, b, c };
  }

  it('moves a job to a new position', () => {
    const qm = newQueue();
    const { a, b, c } = queueThree(qm);
    expect(qm.jobs.map((j) => j.id)).toEqual([a.id, b.id, c.id]);

    qm.reorderJob(c.id, 0);
    expect(qm.jobs.map((j) => j.id)).toEqual([c.id, a.id, b.id]);
  });

  it('ignores an unknown id or an out-of-range index', () => {
    const qm = newQueue();
    const { a } = queueThree(qm);
    const before = qm.jobs.map((j) => j.id);

    qm.reorderJob('does-not-exist', 0);
    qm.reorderJob(a.id, 99);
    qm.reorderJob(a.id, -1);
    expect(qm.jobs.map((j) => j.id)).toEqual(before);
  });
});

describe('QueueManager configurable slot count', () => {
  it('only starts as many jobs at once as getMaxSlots() currently returns', async () => {
    const qm = newQueue(2);
    for (const letter of ['a', 'b', 'c', 'd', 'e']) {
      qm.enqueue(specFor({ url: `https://www.youtube.com/watch?v=${letter}` }), letter, 'ph-music', 'Music', `/${letter}/`);
    }
    await vi.waitFor(() => expect(spawnDownloadMock).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 20)); // give it time to (wrongly) start more
    expect(spawnDownloadMock).toHaveBeenCalledTimes(2);
    expect(qm.jobs.filter((j) => j.status === 'run')).toHaveLength(2);
    expect(qm.jobs.filter((j) => j.status === 'wait')).toHaveLength(3);
  });

  it('picks up a raised slot count via refreshSlots(), without waiting for an unrelated queue event', async () => {
    let slots = 1;
    const qm = new QueueManager(
      async () => '/usr/bin/yt-dlp',
      () => ({}),
      () => {},
      () => slots,
      () => {},
      TEST_PERSIST_DEBOUNCE_MS,
    );
    qm.enqueue(specFor({ url: 'https://www.youtube.com/watch?v=aaa' }), 'first', 'ph-music', 'Music', '/a/');
    const second = qm.enqueue(specFor({ url: 'https://www.youtube.com/watch?v=zzz' }), 'second', 'ph-music', 'Music', '/b/');
    await vi.waitFor(() => expect(spawnDownloadMock).toHaveBeenCalledTimes(1));
    expect(qm.jobs.find((j) => j.id === second.id)?.status).toBe('wait');

    slots = 2; // e.g. the user just raised "Parallel downloads" in Settings
    qm.refreshSlots();
    await vi.waitFor(() => expect(spawnDownloadMock).toHaveBeenCalledTimes(2));
    expect(qm.jobs.find((j) => j.id === second.id)?.status).toBe('run');
  });
});

describe('QueueManager persistence (persistQueue / restore)', () => {
  it('debounces rapid changes into a single persisted write carrying the final state', async () => {
    const persisted: PersistedQueueJob[][] = [];
    const qm = newQueue(3, (entries) => {
      persisted.push(entries);
    });
    const a = qm.enqueue(specFor({ url: 'https://www.youtube.com/watch?v=a' }), 'A', 'ph-music', 'Music', '/a/', { stage: 'waiting' });
    qm.enqueue(specFor({ url: 'https://www.youtube.com/watch?v=b' }), 'B', 'ph-music', 'Music', '/b/', { stage: 'waiting' });
    // A second change inside the debounce window — must NOT produce a second write.
    await new Promise((r) => setTimeout(r, TEST_PERSIST_DEBOUNCE_MS / 2));
    qm.reorderJob(a.id, 1);

    await new Promise((r) => setTimeout(r, TEST_PERSIST_DEBOUNCE_MS * 4));
    expect(persisted).toHaveLength(1);
    expect(persisted[0].map((e) => e.job.title)).toEqual(['B', 'A']);
  });

  it('normalizes a `run` job to `wait` with its progress fields zeroed before persisting — nothing survives a restart to actually resume', async () => {
    let lastPersisted: PersistedQueueJob[] = [];
    const qm = newQueue(3, (entries) => {
      lastPersisted = entries;
    });
    qm.enqueue(specFor(), 'Running Job', 'ph-music', 'Music', '/a/');
    await vi.waitFor(() => expect(spawnDownloadMock).toHaveBeenCalledTimes(1));
    expect(qm.jobs[0].status).toBe('run');

    await new Promise((r) => setTimeout(r, TEST_PERSIST_DEBOUNCE_MS * 4));
    expect(lastPersisted).toHaveLength(1);
    expect(lastPersisted[0].job.status).toBe('wait');
    expect(lastPersisted[0].job.pct).toBe(0);
    expect(lastPersisted[0].job.speedMBs).toBe(0);
  });

  it('never persists a `done` job — it already lives permanently in History', async () => {
    let lastPersisted: PersistedQueueJob[] = [];
    const qm = newQueue(3, (entries) => {
      lastPersisted = entries;
    });
    qm.enqueue(specFor(), 'Finished Job', 'ph-music', 'Music', '/a/');
    await vi.waitFor(() => expect(spawnDownloadMock).toHaveBeenCalledTimes(1));
    // spawnDownload's 4th argument is the onExit callback, so this runs the real completion path.
    const onExit = spawnDownloadMock.mock.calls[0][3] as (code: number | null) => void;
    onExit(0);
    expect(qm.jobs[0].status).toBe('done');

    await new Promise((r) => setTimeout(r, TEST_PERSIST_DEBOUNCE_MS * 4));
    expect(lastPersisted).toEqual([]);
  });

  it('restore() repopulates the queue and starts a `wait` job through the normal pump()', async () => {
    const qm = newQueue(3);
    const spec = specFor({ url: 'https://www.youtube.com/watch?v=restored' });
    const job = {
      id: 'restored-1', url: spec.url, title: 'Restored', icon: 'ph-music', status: 'wait' as const,
      pct: 0, speedMBs: 0, etaSeconds: 0, dest: '/a/', stage: 'queued', fragments: '', presetLabel: 'Music',
      createdAt: Date.now(), rawLog: [], archivedItems: [],
    };
    qm.restore([{ job, spec }]);
    await vi.waitFor(() => expect(spawnDownloadMock).toHaveBeenCalledTimes(1));
    expect(qm.jobs.find((j) => j.id === 'restored-1')?.status).toBe('run');
  });

  it('restore() skips a malformed entry instead of crashing on it', () => {
    const qm = newQueue(3);
    expect(() => qm.restore([{ job: {} as unknown as PersistedQueueJob['job'], spec: {} as unknown as DownloadSpec }])).not.toThrow();
    expect(qm.jobs).toHaveLength(0);
  });
});
