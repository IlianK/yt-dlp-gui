// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';

// These spies run the real implementation unless a test swaps in a fake, so some tests drive a
// shell-script "yt-dlp" and others a fake process they control directly.
const mocks = vi.hoisted(() => ({
  spawnDownload: vi.fn(),
  predictFilename: vi.fn(),
  predictPlaylistFilenames: vi.fn(),
  listVideoIds: vi.fn(),
}));
vi.mock('../electron/ytdlpBin', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../electron/ytdlpBin')>();
  return { ...actual, ...mocks };
});

import * as ytdlpBin from '../electron/ytdlpBin';
import { QueueManager, shutdownQueues } from '../electron/queue';
import type { QueueTimings } from '../electron/queue';
import { builtinPresets, builtinRules } from '@shared/defaults';
import type { DownloadSpec, PersistedQueueJob, QueueJob } from '@shared/types';

const actual = await vi.importActual<typeof import('../electron/ytdlpBin')>('../electron/ytdlpBin');
const { parseProgressLine } = ytdlpBin;

const preset = builtinPresets().find((p) => p.key === 'music')!;
const rule = builtinRules().find((r) => r.key === preset.ruleKey)!;

let dir: string;

function specFor(overrides: Partial<DownloadSpec> = {}): DownloadSpec {
  return {
    url: 'https://www.youtube.com/watch?v=abc123',
    isPlaylist: false,
    presetKey: preset.key,
    ruleKey: rule.key,
    tokens: rule.tokens,
    extras: preset.extras,
    advanced: preset.advanced,
    fileFlags: { archive: true, restrict: false, nooverwrite: false, continueDl: true, partfolder: false },
    libraryRoot: dir,
    ...overrides,
  };
}

function newQueue(opts: {
  bin?: () => Promise<string | null>;
  slots?: number;
  onFinished?: (job: QueueJob, spec: DownloadSpec) => void;
  persist?: (entries: PersistedQueueJob[]) => void | Promise<void>;
  debounceMs?: number;
  timings?: Partial<QueueTimings>;
} = {}) {
  return new QueueManager(
    opts.bin ?? (async () => '/usr/bin/yt-dlp'),
    () => ({}),
    opts.onFinished ?? (() => {}),
    () => opts.slots ?? 3,
    opts.persist ?? (() => {}),
    opts.debounceMs ?? 10,
    opts.timings,
  );
}

type FakeProc = ChildProcess & { kill: ReturnType<typeof vi.fn> };
function fakeProc(): FakeProc {
  const p = new EventEmitter() as FakeProc;
  p.kill = vi.fn(() => true);
  return p;
}

// What start() handed to spawnDownload for its n-th spawn.
function spawned(n = 0) {
  const call = mocks.spawnDownload.mock.calls[n];
  return {
    proc: mocks.spawnDownload.mock.results[n].value.proc as FakeProc,
    onUpdate: call[2] as (u: ytdlpBin.ProgressUpdate) => void,
    onExit: call[3] as (code: number | null, signal?: NodeJS.Signals | null, error?: Error) => void,
    line: (l: string) => {
      const u = parseProgressLine(l);
      if (u) (call[2] as (u: ytdlpBin.ProgressUpdate) => void)(u);
    },
  };
}

async function fakeYtdlp(body: string): Promise<string> {
  const p = path.join(dir, `yt-dlp-${Math.random().toString(36).slice(2)}`);
  await fs.writeFile(p, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return p;
}

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yt-dlp-gui-queue-'));
  mocks.spawnDownload.mockReset().mockImplementation(() => ({ proc: fakeProc() }));
  mocks.predictFilename.mockReset().mockImplementation(actual.predictFilename);
  mocks.predictPlaylistFilenames.mockReset().mockImplementation(actual.predictPlaylistFilenames);
  mocks.listVideoIds.mockReset().mockImplementation(actual.listVideoIds);
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('a per-item ERROR while yt-dlp keeps going (real process)', () => {
  it('keeps the job running and its slot taken, then fails it at exit while still recording what did download', async () => {
    mocks.spawnDownload.mockImplementation(actual.spawnDownload);
    const bin = await fakeYtdlp(`cat <<'EOF'
[download] Downloading item 1 of 3
[download] Destination: /lib/Music/Song One.f399.mp4
[download] 100% of 1.00MiB in 00:00:01 at 1.00MiB/s
[download] Destination: /lib/Music/Song One.f251.webm
[download] 100% of 1.00MiB in 00:00:01 at 1.00MiB/s
[Merger] Merging formats into "/lib/Music/Song One.webm"
[debug] Adding to archive: youtube aaa111
[download] Downloading item 2 of 3
EOF
cat >&2 <<'EOF'
ERROR: [youtube] bbb222: Private video. Sign in if you've been granted access to this video. Use --cookies-from-browser or --cookies for the authentication.
EOF
sleep 0.4
cat <<'EOF'
[download] Downloading item 3 of 3
[download] Destination: /lib/Music/Song Three.webm
[download] 100% of 2.00MiB in 00:00:02 at 1.00MiB/s
[ExtractAudio] Destination: /lib/Music/Song Three.opus
[debug] Adding to archive: youtube ccc333
EOF
exit 1`);
    const finished: QueueJob[] = [];
    const qm = newQueue({ bin: async () => bin, slots: 1, onFinished: (j) => finished.push(j) });
    const job = qm.enqueue(specFor({ isPlaylist: true }), 'Playlist', 'ph-queue', 'Music', '/lib/Music/');
    const second = qm.enqueue(specFor(), 'Next', 'ph-music', 'Music', '/lib/Music/', { stage: 'later' });

    await vi.waitFor(() => expect(job.rawLog.some((l) => l.includes('Private video'))).toBe(true), { timeout: 3000 });
    expect(job.status).toBe('run');
    expect(qm.running).toBe(1);
    expect(job.stage).toMatch(/^item 2 of 3: private video/);
    qm.togglePrimary(second.id); // queue another one: it must wait, the slot is still taken
    await tick(50);
    expect(qm.jobs.find((j) => j.id === second.id)?.status).toBe('wait');

    await vi.waitFor(() => expect(job.status).toBe('err'), { timeout: 3000 });
    expect(job.error).toMatch(/item 2 of 3: private video/);
    expect(job.errorIsCookies).toBe(false);
    expect(finished).toHaveLength(1);
    expect(finished[0].archivedItems).toEqual([
      { videoId: 'aaa111', title: 'Song One', dest: '/lib/Music/' },
      { videoId: 'ccc333', title: 'Song Three', dest: '/lib/Music/' },
    ]);
    expect(job.archivedItems).toEqual([]); // recorded once; a retry won't record them again
    await vi.waitFor(() => expect(qm.jobs.find((j) => j.id === second.id)?.status).not.toBe('wait'), { timeout: 3000 });
  });

  it('treats exit code 101 (yt-dlp stopping early on purpose) as success', async () => {
    mocks.spawnDownload.mockImplementation(actual.spawnDownload);
    const bin = await fakeYtdlp(`echo '[download] Downloading item 1 of 4'\nexit 101`);
    const finished: QueueJob[] = [];
    const qm = newQueue({ bin: async () => bin, onFinished: (j) => finished.push(j) });
    const job = qm.enqueue(specFor({ isPlaylist: true }), 'Playlist', 'ph-queue', 'Music', '/lib/');
    await vi.waitFor(() => expect(job.status).toBe('done'), { timeout: 3000 });
    expect(finished).toHaveLength(1);
  });

  it('fails a job whose yt-dlp cannot be executed instead of leaving it stuck in run', async () => {
    mocks.spawnDownload.mockImplementation(actual.spawnDownload);
    const bin = path.join(dir, 'yt-dlp-not-executable');
    await fs.writeFile(bin, '#!/bin/sh\nexit 0\n', { mode: 0o644 });
    const qm = newQueue({ bin: async () => bin });
    const job = qm.enqueue(specFor(), 'Song', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(job.status).toBe('err'), { timeout: 3000 });
    expect(job.error).toMatch(/couldn't be run/);
    expect(qm.running).toBe(0);
  });
});

describe('yt-dlp invocations', () => {
  it('download, filename prediction and id listing all run with --ignore-config', async () => {
    const bin = await fakeYtdlp(`printf '%s\\n' "$@"`); // echoes its argv, one per line
    const built = ['--ignore-config', '-x', 'https://example.com/v']; // as buildDownloadCommand emits it
    expect(await actual.predictFilename(bin, built)).toBe('--ignore-config');
    const listed = await actual.listVideoIds(bin, 'https://example.com/list', undefined, ['--proxy', 'http://proxy:8080']);
    expect(listed[0]).toBe('--ignore-config');
    expect(listed.join(' ')).toContain('--proxy http://proxy:8080');
    const lines: string[] = [];
    await new Promise<void>((resolve) => {
      actual.spawnDownload(bin, built, () => {}, () => resolve(), (l) => lines.push(l));
    });
    expect(lines[0]).toBe('--ignore-config');
  });

  it('a listing cut off by its timeout returns the whole ids it printed so far, and returns promptly', async () => {
    const bin = await fakeYtdlp(`echo id1\necho id2\nprintf 'id3-cut-off'\nsleep 5`);
    const startedAt = Date.now();
    expect(await actual.listVideoIds(bin, 'https://www.youtube.com/@big/videos', undefined, [], 300)).toEqual(['id1', 'id2']);
    expect(Date.now() - startedAt).toBeLessThan(2000);
  });
});

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe.skipIf(process.platform === 'win32')('stopping a download stops what yt-dlp started', () => {
  // The fake yt-dlp starts a child (standing in for its ffmpeg step) and
  // waits on it, the way yt-dlp waits on a merge or -x conversion.
  async function startWithChild(): Promise<{ qm: QueueManager; job: QueueJob; childPid: number; ytdlpPid: number }> {
    mocks.spawnDownload.mockImplementation(actual.spawnDownload);
    const pidFile = path.join(dir, 'child.pid');
    const bin = await fakeYtdlp(`sleep 30 &\necho $! > '${pidFile}'\nwait`);
    const qm = newQueue({ bin: async () => bin });
    const job = qm.enqueue(specFor(), 'Song', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(async () => expect((await fs.readFile(pidFile, 'utf8')).trim()).toMatch(/^\d+$/), { timeout: 3000 });
    const childPid = Number((await fs.readFile(pidFile, 'utf8')).trim());
    const ytdlpPid = mocks.spawnDownload.mock.results[0].value.proc.pid as number;
    expect(isAlive(childPid)).toBe(true);
    return { qm, job, childPid, ytdlpPid };
  }

  it('pause kills the child process too, not just yt-dlp', async () => {
    const { qm, job, childPid, ytdlpPid } = await startWithChild();
    qm.togglePrimary(job.id);
    expect(job.status).toBe('paused');
    await vi.waitFor(() => expect(isAlive(childPid)).toBe(false), { timeout: 3000 });
    await vi.waitFor(() => expect(isAlive(ytdlpPid)).toBe(false), { timeout: 3000 });
  });

  it('quitting (shutdownQueues) kills the child process too', async () => {
    const { childPid } = await startWithChild();
    await shutdownQueues();
    await vi.waitFor(() => expect(isAlive(childPid)).toBe(false), { timeout: 3000 });
  });
});

describe('process ownership', () => {
  it('pause + resume while start() is still awaiting spawns yt-dlp only once', async () => {
    const pending: ((v: string) => void)[] = [];
    const qm = newQueue({ bin: () => new Promise((r) => pending.push(r)) });
    const job = qm.enqueue(specFor(), 'Song', 'ph-music', 'Music', '/lib/');
    qm.togglePrimary(job.id); // pause
    qm.togglePrimary(job.id); // resume: a second start() begins
    expect(pending).toHaveLength(2);
    for (const resolve of pending) resolve('/usr/bin/yt-dlp');
    await tick();
    expect(mocks.spawnDownload).toHaveBeenCalledTimes(1);
    expect(job.status).toBe('run');
  });

  it("an old process's exit doesn't clear the newer process's handle", async () => {
    const qm = newQueue();
    const job = qm.enqueue(specFor(), 'Song', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    const first = spawned(0);
    qm.togglePrimary(job.id); // pause → first proc killed
    expect(first.proc.kill).toHaveBeenCalledWith('SIGTERM');
    qm.togglePrimary(job.id); // resume
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(2));
    const second = spawned(1);

    first.onExit(null, 'SIGTERM'); // the killed one finally closes
    first.line('[download]  99.0% of 1.00MiB at 1.00MiB/s ETA 00:01'); // stray output from it
    expect(job.status).toBe('run');
    expect(job.pct).toBe(0);

    qm.togglePrimary(job.id); // pausing must still reach the live process
    expect(second.proc.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('Remove kills the process even after an item error', async () => {
    const qm = newQueue();
    const job = qm.enqueue(specFor({ isPlaylist: true }), 'Playlist', 'ph-queue', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    const s = spawned(0);
    s.line('ERROR: [youtube] xyz: Video unavailable');
    expect(job.status).toBe('run');
    qm.removeJob(job.id);
    expect(s.proc.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('a running job killed by a signal fails and frees its slot', async () => {
    const qm = newQueue({ slots: 1 });
    const job = qm.enqueue(specFor(), 'A', 'ph-music', 'Music', '/lib/');
    const next = qm.enqueue(specFor(), 'B', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    spawned(0).onExit(null, 'SIGKILL');
    expect(job.status).toBe('err');
    expect(job.error).toMatch(/SIGKILL/);
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(2));
    expect(next.status).toBe('run');
  });

  it('an exception while starting marks the job failed instead of wedging its slot', async () => {
    const qm = newQueue({ slots: 1 });
    const broken = { ...specFor(), advanced: undefined } as unknown as DownloadSpec; // buildDownloadCommand throws
    const job = qm.enqueue(broken, 'Broken', 'ph-music', 'Music', '/lib/');
    const next = qm.enqueue(specFor(), 'Next', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(job.status).toBe('err'));
    expect(job.error).toMatch(/couldn't start this download/);
    await vi.waitFor(() => expect(next.status).toBe('run'));
  });
});

describe('queue stage labels', () => {
  it('a Destination line moves the stage on from "starting", and a playlist keeps its "item N of M" prefix', async () => {
    const qm = newQueue();
    const job = qm.enqueue(specFor({ isPlaylist: true }), 'Playlist', 'ph-queue', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    const s = spawned(0);
    expect(job.stage).toBe('starting');
    s.line('[download] Downloading item 2 of 5');
    expect(job.stage).toBe('item 2 of 5');
    s.line('[download] Destination: /lib/Music/Song.f399.mp4');
    expect(job.stage).toBe('item 2 of 5 · downloading');
    expect(job.title).toBe('Song');
    s.line('[download]  42.0% of 3.00MiB at 1.00MiB/s ETA 00:02');
    expect(job.stage).toBe('item 2 of 5 · downloading');
    s.line('[Merger] Merging formats into "/lib/Music/Song.webm"');
    expect(job.stage).toBe('item 2 of 5 · merging video + audio');
  });

  it('a single video just says "downloading"', async () => {
    const qm = newQueue();
    const job = qm.enqueue(specFor(), 'Song', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    spawned(0).line('[download] Destination: /lib/Music/Song.webm');
    expect(job.stage).toBe('downloading');
  });
});

describe('Pause all / Resume all', () => {
  it('Resume all only resumes what Pause all paused — not deferred or individually paused jobs', async () => {
    const qm = newQueue({ slots: 1 });
    const running = qm.enqueue(specFor(), 'Running', 'ph-music', 'Music', '/lib/');
    const queued = qm.enqueue(specFor(), 'Queued', 'ph-music', 'Music', '/lib/');
    const deferred = qm.enqueue(specFor(), 'Deferred', 'ph-link-simple', 'Music', '/lib/', { stage: "waiting — you'll start it" });
    const mine = qm.enqueue(specFor(), 'Mine', 'ph-music', 'Music', '/lib/');
    qm.togglePrimary(mine.id); // individually paused while still queued
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));

    qm.pauseAll();
    expect(running.status).toBe('paused');
    expect(spawned(0).proc.kill).toHaveBeenCalled();
    expect(queued.status).toBe('wait');
    expect(queued.stage).toMatch(/Resume all/);

    qm.resumeAll();
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(2));
    expect(running.status).toBe('run');
    expect(queued.stage).toBe('queued');
    expect(deferred.status).toBe('paused');
    expect(mine.status).toBe('paused');
  });

  it('resuming one job during Pause all starts that job, and only that job', async () => {
    const qm = newQueue({ slots: 3 });
    const a = qm.enqueue(specFor(), 'A', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    qm.pauseAll();
    const b = qm.enqueue(specFor(), 'B', 'ph-music', 'Music', '/lib/'); // added while paused: held
    expect(b.status).toBe('wait');
    expect(b.stage).toMatch(/Resume all/);

    qm.togglePrimary(a.id);
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(2));
    expect(a.status).toBe('run');
    await tick();
    expect(b.status).toBe('wait');
    expect(qm.isGloballyPaused).toBe(true);

    qm.togglePrimary(b.id); // a held row's play button starts it too
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(3));
    expect(b.status).toBe('run');
  });

  it('after a restart, nothing Pause all covered starts on its own — Resume all releases both kinds', async () => {
    let saved: PersistedQueueJob[] = [];
    const before = newQueue({ slots: 1, persist: (e) => void (saved = e), debounceMs: 10_000 });
    before.enqueue(specFor(), 'Was running', 'ph-music', 'Music', '/lib/');
    before.enqueue(specFor(), 'Was queued', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    before.pauseAll();
    await shutdownQueues();
    mocks.spawnDownload.mockClear();

    const after = newQueue({ slots: 3 });
    after.restore(saved);
    await tick();
    expect(mocks.spawnDownload).not.toHaveBeenCalled();
    expect(after.jobs.map((j) => [j.title, j.status])).toEqual([['Was running', 'paused'], ['Was queued', 'paused']]);

    after.resumeAll();
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(2));
  });
});

describe('persistence', () => {
  it('still writes during a download whose progress lines never pause (max wait)', async () => {
    let writes = 0;
    const qm = newQueue({ persist: () => void writes++, debounceMs: 40, timings: { persistMaxWaitMs: 100 } });
    qm.enqueue(specFor(), 'Song', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    writes = 0;
    const s = spawned(0);
    for (let i = 0; i < 25; i++) {
      s.line(`[download]  ${i}.0% of 10.00MiB at 1.00MiB/s ETA 00:09`);
      await tick(15);
    }
    expect(writes).toBeGreaterThanOrEqual(2);
  });

  it('persists a copy of each job, not the live object', async () => {
    const saved: PersistedQueueJob[][] = [];
    const qm = newQueue({ persist: (e) => void saved.push(e) });
    const job = qm.enqueue(specFor(), 'Later', 'ph-music', 'Music', '/lib/', { stage: 'later' });
    await vi.waitFor(() => expect(saved).toHaveLength(1));
    qm.togglePrimary(job.id); // paused → wait → run, after the snapshot was taken
    expect(job.status).toBe('run');
    expect(saved[0][0].job.status).toBe('paused');
  });

  it('restore() turns a saved `run` job back into `wait` so it gets a process and does not hold a slot forever', async () => {
    const qm = newQueue({ slots: 1 });
    const spec = specFor();
    const job: QueueJob = {
      id: 'r1', url: spec.url, title: 'Saved as run', icon: 'ph-music', status: 'run', pct: 40, speedMBs: 1, etaSeconds: 3,
      dest: '/lib/', stage: 'downloading', fragments: '', presetLabel: 'Music', createdAt: Date.now(), rawLog: [], archivedItems: [],
    };
    qm.restore([{ job, spec }]);
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
  });

  it('shutdown kills running downloads, writes the queue at once with them as `wait`, and starts nothing new', async () => {
    let last: PersistedQueueJob[] = [];
    const qm = newQueue({ slots: 1, persist: (e) => void (last = e), debounceMs: 10_000 });
    const job = qm.enqueue(specFor(), 'Running', 'ph-music', 'Music', '/lib/');
    qm.enqueue(specFor(), 'Waiting', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    const s = spawned(0);

    await shutdownQueues();
    expect(s.proc.kill).toHaveBeenCalledWith('SIGTERM');
    expect(last.map((e) => [e.job.title, e.job.status])).toEqual([['Running', 'wait'], ['Waiting', 'wait']]);

    s.onExit(null, 'SIGTERM');
    await tick();
    expect(job.status).toBe('run'); // not turned into a failure by our own kill
    expect(mocks.spawnDownload).toHaveBeenCalledTimes(1);
  });
});

describe('pre-seeding the archive for files already on disk', () => {
  const ids = ['id0', 'id1', 'id2', 'id3', 'id4', 'id5', 'id6', 'id7', 'id8', 'id9'];
  const seedSpec = () => specFor({ url: 'https://www.youtube.com/playlist?list=PLx', isPlaylist: true, fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: false } });

  it('predicts playlist items in batches with their positions, and matches the finished file whatever its extension', async () => {
    const many = Array.from({ length: 25 }, (_, i) => `id${i}`);
    await fs.writeFile(path.join(dir, 'Track id3.opus'), ''); // -x left .opus; --print filename says .webm
    await fs.writeFile(path.join(dir, 'Track id5.webm.part'), ''); // unfinished: not a match
    await fs.writeFile(path.join(dir, 'Track id7.description'), '');
    await fs.writeFile(path.join(dir, 'Track id21.webm'), '');
    mocks.listVideoIds.mockResolvedValue(many);
    let inFlight = 0;
    let maxInFlight = 0;
    mocks.predictPlaylistFilenames.mockImplementation(async (_bin: string, _argv: string[], batch: string[]) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await tick(10);
      inFlight--;
      return new Map(batch.map((id) => [id, path.join(dir, `Track ${id}.webm`)]));
    });
    const qm = newQueue();
    qm.enqueue(seedSpec(), 'Playlist', 'ph-queue', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1), { timeout: 3000 });
    const calls = mocks.predictPlaylistFilenames.mock.calls;
    expect(calls.map((c) => c[2].length)).toEqual([10, 10, 5]);
    expect(calls[2][3]).toBe('21,22,23,24,25');
    expect(calls[0][1].at(-1)).toBe('https://www.youtube.com/playlist?list=PLx');
    expect(mocks.predictFilename).not.toHaveBeenCalled();
    expect(maxInFlight).toBeLessThanOrEqual(3);
    expect((await fs.readFile(path.join(dir, 'archive.txt'), 'utf8')).split('\n').filter(Boolean).sort()).toEqual(['youtube id21', 'youtube id3']);
  });

  it('parallel jobs share one small pool of predictions', async () => {
    mocks.listVideoIds.mockResolvedValue(Array.from({ length: 20 }, (_, i) => `id${i}`));
    let inFlight = 0;
    let maxInFlight = 0;
    mocks.predictPlaylistFilenames.mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await tick(10);
      inFlight--;
      return new Map();
    });
    const qm = newQueue({ slots: 3 });
    for (const list of ['PL1', 'PL2', 'PL3']) qm.enqueue({ ...seedSpec(), url: `https://www.youtube.com/playlist?list=${list}` }, list, 'ph-queue', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(3), { timeout: 3000 });
    expect(mocks.predictPlaylistFilenames).toHaveBeenCalledTimes(6);
    expect(maxInFlight).toBeLessThanOrEqual(3);
  });

  it('gives up after its time budget and starts the real download anyway', async () => {
    mocks.listVideoIds.mockResolvedValue(Array.from({ length: 40 }, (_, i) => `id${i}`));
    mocks.predictPlaylistFilenames.mockImplementation(async () => {
      await tick(80);
      return new Map();
    });
    const qm = newQueue({ timings: { preseedBudgetMs: 60 } });
    qm.enqueue(seedSpec(), 'Playlist', 'ph-queue', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(mocks.predictPlaylistFilenames.mock.calls.length).toBeLessThan(4);
    for (const c of mocks.predictPlaylistFilenames.mock.calls) expect(c[4]).toBeLessThanOrEqual(60);
  });

  it('leaves positions to the playlist range when one is set', async () => {
    mocks.listVideoIds.mockResolvedValue(['id4', 'id5']);
    mocks.predictPlaylistFilenames.mockResolvedValue(new Map());
    const qm = newQueue();
    qm.enqueue({ ...seedSpec(), playlist: { mode: 'range', range: '4-5', order: 'Playlist order', folder: 'Use library rule' } }, 'Range', 'ph-queue', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(mocks.predictPlaylistFilenames.mock.calls[0][3]).toBeUndefined();
  });

  it('predictPlaylistFilenames limits yt-dlp to the batch and reads id<TAB>path lines', async () => {
    const bin = await fakeYtdlp(`printf '%s\\n' "$@" > "${'$'}0.args"; printf 'idA\\t/lib/My List/A.webm\\nother\\t/x.webm\\nidB\\t/lib/My List/B.webm\\n'`);
    const got = await actual.predictPlaylistFilenames(bin, ['--ignore-config', '-o', 'x', 'https://www.youtube.com/playlist?list=PLx'], ['idA', 'idB'], '3,9');
    expect([...got]).toEqual([['idA', '/lib/My List/A.webm'], ['idB', '/lib/My List/B.webm']]);
    const args = (await fs.readFile(bin + '.args', 'utf8')).split('\n');
    expect(args).toContain("id~='^(?:idA|idB)$'");
    expect(args.slice(args.indexOf('--playlist-items'), args.indexOf('--playlist-items') + 2)).toEqual(['--playlist-items', '3,9']);
    expect(args.filter(Boolean).at(-1)).toBe('https://www.youtube.com/playlist?list=PLx');
  });

  it('is skipped for a non-YouTube link', async () => {
    const qm = newQueue();
    qm.enqueue({ ...seedSpec(), url: 'https://vimeo.com/showcase/123' }, 'Showcase', 'ph-queue', 'Music', '/lib/');
    await vi.waitFor(() => expect(mocks.spawnDownload).toHaveBeenCalledTimes(1));
    expect(mocks.listVideoIds).not.toHaveBeenCalled();
    expect(mocks.predictFilename).not.toHaveBeenCalled();
    expect(mocks.predictPlaylistFilenames).not.toHaveBeenCalled();
  });

  it('the single-video check (archive off) also matches an extracted/remuxed file', async () => {
    await fs.writeFile(path.join(dir, 'Clip.opus'), '');
    mocks.predictFilename.mockResolvedValue(path.join(dir, 'Clip.webm'));
    const qm = newQueue();
    const job = qm.enqueue(specFor({ fileFlags: { archive: false, restrict: false, nooverwrite: true, continueDl: true, partfolder: false } }), 'Clip', 'ph-music', 'Music', '/lib/');
    await vi.waitFor(() => expect(job.status).toBe('done'));
    expect(job.title).toBe('Clip');
    expect(mocks.spawnDownload).not.toHaveBeenCalled();
  });
});
