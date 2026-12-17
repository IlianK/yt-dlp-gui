// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { ChildProcess } from 'node:child_process';
import { buildDownloadCommand, joinPath, playlistItems } from '../shared/commandBuilder';
import { lookupArgs } from '../shared/lookupArgs';
import { spawnDownload, killProcessTree, predictFilename, predictPlaylistFilenames, listVideoIds, appendArchiveIds, listArchiveEntries } from './ytdlpBin';
import type { ProgressUpdate } from './ytdlpBin';
import type { AccessState, ArchiveMeta, BuiltCommand, DownloadSpec, HistoryEntry, PersistedQueueJob, QueueJob } from '../shared/types';

// Queue saves are debounced: emitUpdate() runs on every progress line, several times a second.
const DEFAULT_PERSIST_DEBOUNCE_MS = 800;
// A busy download never goes quiet, so a pending save is still written within this long.
const DEFAULT_PERSIST_MAX_WAIT_MS = 5_000;

const MAX_PRESEED_CANDIDATES = 200;
// Each prediction is a full yt-dlp extraction, so only a few run queue-wide and
// a job's check gives up after a budget rather than holding its download back.
const PRESEED_CONCURRENCY = 3;
// Playlist ids predicted per yt-dlp call.
const PRESEED_BATCH = 10;
const DEFAULT_PRESEED_BUDGET_MS = 30_000;
// The id listing gets at most this share of the budget, leaving time to check what it found.
const PRESEED_LISTING_SHARE = 0.5;
const PREDICT_TIMEOUT_MS = 20_000;

const MAX_LOG_LINES = 500;

// Stage labels that double as markers so resumeAll() only undoes pauseAll()'s own pause;
// as the stage they also survive a restart and tell the user why the row isn't moving.
const PAUSED_BY_ALL_STAGE = 'paused with Pause all';
export const HELD_BY_PAUSE_ALL_STAGE = 'queued — waiting for Resume all';

// Sidecars and leftovers that share a video's file stem but aren't the video.
const NOT_THE_DOWNLOAD = new Set(['part', 'ytdl', 'temp', 'tmp', 'description', 'json', 'vtt', 'srt', 'ass', 'lrc', 'ttml', 'webp', 'jpg', 'jpeg', 'png']);

/** The finished file for a predicted path: `--print filename` names it before post-processing,
 *  so this matches the stem plus any one extension, skipping sidecars and partial downloads. */
async function findExistingOutput(predicted: string): Promise<string | null> {
  const dir = path.dirname(predicted);
  const stem = path.basename(predicted).replace(/\.[^./]+$/, '');
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return null;
  }
  const hit = names.find((n) => {
    if (!n.startsWith(stem + '.')) return false;
    const ext = n.slice(stem.length + 1);
    return !!ext && !ext.includes('.') && !NOT_THE_DOWNLOAD.has(ext.toLowerCase());
  });
  return hit ? path.join(dir, hit) : null;
}

/** A display title from an output path, without extension or a merge part's ".f<format id>"
 *  (Title.f399.mp4); format ids contain a digit, so an ordinary ".f…" word survives. */
export function titleFromPath(p: string): string {
  // Also drops the " [<video id>]" suffix the built-in rules add to keep same-title videos apart.
  return path.basename(p).replace(/\.[^./]+$/, '').replace(/\.f[^.\s/\\]*\d[^.\s/\\]*$/, '').replace(/ \[[\w-]{11}\]$/, '');
}

// Pre-seeding probes candidates as youtube.com/watch?v=<id> and records them
// under the 'youtube' extractor key, so it only means anything for YouTube.
function isYouTubeUrl(url: string): boolean {
  try {
    return /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** One ERROR line from a still-running process; yt-dlp carries on past a failed playlist item,
 *  so these only decide the job's status once the process exits (see finish()). */
interface ItemError {
  message: string;
  isCookies: boolean;
}

function summarizeErrors(errors: ItemError[]): string {
  if (errors.length === 1) return errors[0].message;
  return `${errors.length} errors — first: ${errors[0].message} (the log has the rest)`;
}

export interface QueueTimings {
  persistMaxWaitMs: number;
  preseedBudgetMs: number;
}

// Every QueueManager alive in this process, so main.ts can stop downloads
// and flush the queue on quit without reaching into ipc.ts — see shutdownQueues.
const liveQueues = new Set<QueueManager>();

/** Called from main.ts on before-quit. */
export async function shutdownQueues(): Promise<void> {
  await Promise.all([...liveQueues].map((q) => q.shutdown()));
}

export class QueueManager extends EventEmitter {
  jobs: QueueJob[] = [];
  private procs = new Map<string, ChildProcess>();
  private specs = new Map<string, DownloadSpec>();
  /** Bumped by every start(); a superseded start() or late write-error diagnosis then backs off. */
  private attempts = new Map<string, number>();
  private itemErrors = new Map<string, ItemError[]>();
  /** "item N of M" for the playlist item currently being worked on. */
  private itemLabels = new Map<string, string>();
  /** Jobs the user resumed one by one while Pause all is on. */
  private resumedDuringPause = new Set<string>();
  /** Pre-seed predictions, shared by every job — see withPredictSlot. */
  private predictSlotsFree = PRESEED_CONCURRENCY;
  private predictWaiters: (() => void)[] = [];
  private globalPause = false;
  private shuttingDown = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistDueAt: number | null = null;
  private timings: QueueTimings;

  constructor(
    private getBin: () => Promise<string | null>,
    private getAccess: () => AccessState,
    private onFinished: (job: QueueJob, spec: DownloadSpec) => void,
    private getMaxSlots: () => number,
    private persistQueue: (entries: PersistedQueueJob[]) => void | Promise<void>,
    private persistDebounceMs: number = DEFAULT_PERSIST_DEBOUNCE_MS,
    timings: Partial<QueueTimings> = {},
  ) {
    super();
    this.timings = {
      persistMaxWaitMs: DEFAULT_PERSIST_MAX_WAIT_MS,
      preseedBudgetMs: DEFAULT_PRESEED_BUDGET_MS,
      ...timings,
    };
    liveQueues.add(this);
  }

  private emitUpdate() {
    this.emit('update', this.jobs);
    this.schedulePersist();
  }

  private schedulePersist() {
    const now = Date.now();
    if (this.persistDueAt === null) this.persistDueAt = now + this.timings.persistMaxWaitMs;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    const delay = Math.max(0, Math.min(this.persistDebounceMs, this.persistDueAt - now));
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistDueAt = null;
      void this.persistNow().catch(() => {});
    }, delay);
  }

  /** Writes every non-`done` job with its spec, `run` saved as `wait` with progress zeroed.
   *  Jobs are copied because the write happens after an async hop. */
  private async persistNow(): Promise<void> {
    const entries: PersistedQueueJob[] = [];
    for (const job of this.jobs) {
      if (job.status === 'done') continue;
      const spec = this.specs.get(job.id);
      if (!spec) continue;
      const copy = this.snapshot(job);
      const restorable: QueueJob =
        copy.status === 'run' ? { ...copy, status: 'wait', stage: 'queued', pct: 0, speedMBs: 0, etaSeconds: 0 } : copy;
      entries.push({ job: restorable, spec });
    }
    await this.persistQueue(entries);
  }

  /** Restores the saved queue at startup. A saved `run` would hold a slot forever, so it becomes `wait`;
   *  Pause all doesn't survive a restart, so jobs it held come back paused. */
  restore(entries: PersistedQueueJob[]) {
    for (const entry of entries) {
      if (!entry?.job?.id || !entry.spec?.url) continue; // skip anything malformed rather than crash on it
      const job: QueueJob = {
        ...entry.job,
        rawLog: Array.isArray(entry.job.rawLog) ? entry.job.rawLog : [],
        archivedItems: Array.isArray(entry.job.archivedItems) ? entry.job.archivedItems : [],
      };
      if (job.status === 'run') Object.assign(job, { status: 'wait', stage: 'queued', pct: 0, speedMBs: 0, etaSeconds: 0 });
      if (job.status === 'wait' && job.stage === HELD_BY_PAUSE_ALL_STAGE) Object.assign(job, { status: 'paused', stage: PAUSED_BY_ALL_STAGE });
      this.jobs.push(job);
      this.specs.set(job.id, entry.spec);
    }
    if (entries.length) this.emitUpdate();
    this.pump();
  }

  /** On quit: stops every download and saves at once; killed `run` jobs are saved as `wait` for next launch. */
  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    const kills = [...this.procs.keys()].map((id) => this.stopProc(id));
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    this.persistDueAt = null;
    await Promise.all([this.persistNow(), ...kills]);
  }

  get running(): number {
    return this.jobs.filter((j) => j.status === 'run').length;
  }

  /** `deferred` creates the job already `paused` (batch import's "start later"): pausing it afterwards
   *  would be too late, since pump() below can move a `wait` job to `run` before enqueue() returns. */
  enqueue(spec: DownloadSpec, title: string, icon: string, presetLabel: string, dest: string, deferred?: { stage: string }): QueueJob {
    const job: QueueJob = {
      id: randomUUID(), url: spec.url, title, icon, status: deferred ? 'paused' : 'wait', pct: 0, speedMBs: 0, etaSeconds: 0,
      dest, stage: deferred ? deferred.stage : this.globalPause ? HELD_BY_PAUSE_ALL_STAGE : 'queued',
      fragments: '', presetLabel, createdAt: Date.now(),
      videoId: spec.videoId, rawLog: [], archivedItems: [],
    };
    this.jobs.push(job);
    this.specs.set(job.id, spec);
    this.emitUpdate();
    this.pump();
    return job;
  }

  /** Called when the slot count in Settings rises, which no queue state change would otherwise pump() for. */
  refreshSlots() {
    this.pump();
  }

  /** Fills free slots. Synchronous on purpose: start() marks the job `run` before its first await,
   *  so the loop sees the slot taken and a slow pre-seed check never holds other slots back. */
  private pump() {
    if (this.shuttingDown) return;
    // Floored at 1 so a bad or zero saved value can't wedge the queue.
    const maxSlots = Math.max(1, Math.floor(this.getMaxSlots()) || 1);
    while (this.running < maxSlots) {
      const next = this.jobs.find((j) => j.status === 'wait' && (!this.globalPause || this.resumedDuringPause.has(j.id)));
      if (!next) break;
      void this.start(next);
    }
  }

  /** Whether this start() attempt still owns the job: it may have been paused, resumed or deleted
   *  meanwhile, and only the newest attempt may spawn yt-dlp. */
  private isCurrent(job: QueueJob, attempt: number): boolean {
    return !this.shuttingDown && this.attempts.get(job.id) === attempt && job.status === 'run' && this.jobs.includes(job);
  }

  private async start(job: QueueJob) {
    const attempt = (this.attempts.get(job.id) ?? 0) + 1;
    this.attempts.set(job.id, attempt);
    this.resumedDuringPause.delete(job.id);
    this.itemErrors.delete(job.id);
    this.itemLabels.delete(job.id);
    job.status = 'run';
    job.stage = 'starting';
    job.error = undefined;
    job.errorIsCookies = undefined;
    this.emitUpdate();
    try {
      await this.launch(job, attempt);
    } catch (e) {
      // An unexpected error must not leave the job holding a slot as `run` with no process.
      if (this.isCurrent(job, attempt) && !this.procs.has(job.id)) {
        job.status = 'err';
        job.error = `yt-dlp-gui couldn't start this download: ${e instanceof Error ? e.message : String(e)}`;
        this.emitUpdate();
        this.pump();
      }
    }
  }

  private async launch(job: QueueJob, attempt: number) {
    const current = () => this.isCurrent(job, attempt);
    const spec = this.specs.get(job.id);
    const bin = await this.getBin();
    if (!current()) return;
    if (!spec || !bin) {
      job.status = 'err';
      job.error = 'yt-dlp was not found on this machine. Install it, then try again.';
      this.emitUpdate();
      this.pump();
      return;
    }
    const built = buildDownloadCommand(spec, this.getAccess());

    if (spec.fileFlags.nooverwrite) {
      if (built.argv.includes('--download-archive')) {
        // Covers every item of a playlist; see preSeedArchiveForExistingFiles for why.
        if (isYouTubeUrl(spec.url)) {
          job.stage = 'checking what you already have';
          this.emitUpdate();
        }
        await this.preSeedArchiveForExistingFiles(bin, built, spec, current).catch(() => {});
      } else if (!spec.isPlaylist) {
        // Archive off: a single video that already exists is left as it is.
        const predicted = await predictFilename(bin, built.argv).catch(() => null);
        const existing = predicted ? await findExistingOutput(predicted) : null;
        if (existing && current()) {
          job.status = 'done';
          job.pct = 100;
          job.dest = path.dirname(existing) + '/';
          job.title = titleFromPath(existing);
          // "done", since nothing failed, but the stage says the existing file was left untouched.
          job.stage = '⚠ not replaced — "Never overwrite a file" is on and this file already exists';
          this.emitUpdate();
          this.pump();
          return;
        }
      }
    }

    // A job paused or deleted meanwhile must not spawn an untracked yt-dlp process.
    if (!current()) return;

    job.stage = 'starting';
    let proc: ChildProcess | undefined;
    ({ proc } = spawnDownload(
      bin,
      built.argv,
      (u) => {
        if (proc && this.procs.get(job.id) === proc) this.applyUpdate(job.id, u);
      },
      (code, signal, error) => {
        if (proc) this.finish(job.id, proc, code, signal, error);
      },
      (line) => {
        if (proc && this.procs.get(job.id) === proc) this.appendLog(job.id, line);
      },
    ));
    this.procs.set(job.id, proc);
    this.emitUpdate();
  }

  /** Adds already-downloaded videos to archive.txt before the download: `--no-overwrites` still runs
   *  postprocessors (which can crash ffmpeg), an archive hit skips them. Best effort, YouTube only. */
  private async preSeedArchiveForExistingFiles(bin: string, built: BuiltCommand, spec: DownloadSpec, stillWanted: () => boolean): Promise<void> {
    if (!isYouTubeUrl(spec.url)) return;
    const deadline = Date.now() + this.timings.preseedBudgetMs;
    const range = spec.isPlaylist && spec.playlist?.mode === 'range' ? playlistItems(spec.playlist) : undefined;
    const listingMs = Math.round(this.timings.preseedBudgetMs * PRESEED_LISTING_SHARE);
    // A listing cut off by listingMs still returns the ids it got (the first ones).
    const ids = await listVideoIds(bin, spec.url, range, lookupArgs(this.getAccess(), spec.advanced.Network), listingMs).catch(() => []);
    if (!ids.length || !stillWanted()) return;
    const known = new Set((await listArchiveEntries(spec.libraryRoot)).map((e) => e.id));
    const candidates = ids.filter((id) => !known.has(id)).slice(0, MAX_PRESEED_CANDIDATES);
    if (!candidates.length) return;
    // Playlist items are predicted in the playlist's own context, where %(playlist)s and similar fields resolve.
    const positions = new Map(ids.map((id, i) => [id, i + 1]));
    const units: string[][] = [];
    const size = spec.isPlaylist ? PRESEED_BATCH : 1;
    for (let i = 0; i < candidates.length; i += size) units.push(candidates.slice(i, i + size));
    const predict = async (unit: string[], remaining: number): Promise<Map<string, string>> => {
      if (spec.isPlaylist) {
        const items = range ? undefined : unit.map((id) => positions.get(id)).join(',');
        return predictPlaylistFilenames(bin, built.argv, unit, items, remaining);
      }
      const argv = [...built.argv.slice(0, -1), `https://www.youtube.com/watch?v=${unit[0]}`];
      const predicted = await predictFilename(bin, argv, Math.min(PREDICT_TIMEOUT_MS, remaining));
      return new Map(predicted ? [[unit[0], predicted]] : []);
    };
    const existingIds: string[] = [];
    let next = 0;
    const worker = async () => {
      while (next < units.length) {
        const found = await this.withPredictSlot(async () => {
          const remaining = deadline - Date.now();
          if (remaining <= 0 || !stillWanted() || next >= units.length) return 'stop' as const;
          const predicted = await predict(units[next++], remaining).catch(() => new Map<string, string>());
          const hits: string[] = [];
          for (const [id, file] of predicted) if (await findExistingOutput(file)) hits.push(id);
          return hits;
        });
        if (found === 'stop') return;
        existingIds.push(...found);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PRESEED_CONCURRENCY, units.length) }, worker));
    if (existingIds.length) await appendArchiveIds(spec.libraryRoot, existingIds);
  }

  /** Runs `fn` once one of the queue-wide PRESEED_CONCURRENCY slots is free,
   *  so parallel playlist jobs share them instead of each adding their own. */
  private async withPredictSlot<T>(fn: () => Promise<T>): Promise<T> {
    while (this.predictSlotsFree === 0) await new Promise<void>((resolve) => this.predictWaiters.push(resolve));
    this.predictSlotsFree--;
    try {
      return await fn();
    } finally {
      this.predictSlotsFree++;
      this.predictWaiters.shift()?.();
    }
  }

  private appendLog(id: string, line: string) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job || !line.trim()) return;
    job.rawLog.push(line);
    if (job.rawLog.length > MAX_LOG_LINES) job.rawLog.splice(0, job.rawLog.length - MAX_LOG_LINES);
    // No emitUpdate() per line (--verbose would flood the renderer); the log rides on the next update.
  }

  private applyUpdate(id: string, u: ProgressUpdate) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return;
    if (u.itemIndex !== undefined && u.itemCount !== undefined) this.itemLabels.set(id, `item ${u.itemIndex} of ${u.itemCount}`);
    // A playlist job keeps "item N of M" in front of every later stage, so
    // the row always says which item it is on, not just what it is doing.
    const item = this.itemLabels.get(id);
    if (u.pct !== undefined) job.pct = u.pct;
    if (u.speedMBs !== undefined) job.speedMBs = u.speedMBs;
    if (u.etaSeconds !== undefined) job.etaSeconds = u.etaSeconds;
    if (u.stage) job.stage = item && u.stage !== item ? `${item} · ${u.stage}` : u.stage;
    if (u.fragments) job.fragments = u.fragments;
    if (u.destination) {
      job.dest = path.dirname(u.destination) + '/';
      job.title = titleFromPath(u.destination);
    }
    if (u.error) {
      // Recorded only: yt-dlp moves on to the next item, and finish() decides the outcome.
      const entry: ItemError = { message: item ? `${item}: ${u.error}` : u.error, isCookies: !!u.isCookiesError };
      const errors = this.itemErrors.get(id) ?? [];
      errors.push(entry);
      this.itemErrors.set(id, errors);
      job.stage = entry.message;
      if (u.isFfmpegWriteError) void this.diagnoseWriteError(id, entry, job.dest, this.specs.get(id)?.libraryRoot);
    }
    if (u.archivedEntry) {
      // job.title/dest belong to this item: its "Destination:" line always precedes its "Adding to archive".
      job.archivedItems.push({ videoId: u.archivedEntry.id, title: job.title, dest: job.dest });
    }
    this.emitUpdate();
  }

  private finish(id: string, proc: ChildProcess, code: number | null, signal: NodeJS.Signals | null, spawnError?: Error) {
    // Only the job's current process decides its outcome; a paused or deleted job's process is ignored.
    if (this.procs.get(id) !== proc) {
      this.pump();
      return;
    }
    this.procs.delete(id);
    const job = this.jobs.find((j) => j.id === id);
    if (job?.status === 'run') {
      const spec = this.specs.get(id);
      const errors = this.itemErrors.get(id) ?? [];
      // 101 is yt-dlp stopping early on purpose (--break-on-existing,
      // --max-downloads): nothing failed unless an ERROR line says otherwise.
      if (!spawnError && (code === 0 || (code === 101 && !errors.length))) {
        job.status = 'done';
        job.pct = 100;
        job.stage = 'in your library';
        if (spec) this.onFinished(this.snapshot(job), spec);
      } else {
        job.status = 'err';
        job.error = spawnError
          ? `yt-dlp couldn't be run (${spawnError.message}) — check it is installed and executable.`
          : errors.length ? summarizeErrors(errors)
          : code === null ? `yt-dlp was stopped${signal ? ` (${signal})` : ''} before it finished`
          : `yt-dlp exited with code ${code}`;
        job.errorIsCookies = errors.some((e) => e.isCookies);
        // Items that made it are in archive.txt, so record them now; cleared so a retry doesn't repeat them.
        if (spec && job.archivedItems.length) {
          this.onFinished(this.snapshot(job), spec);
          job.archivedItems = [];
        }
      }
    }
    if (job) this.emitUpdate();
    this.pump();
  }

  private snapshot(job: QueueJob): QueueJob {
    return { ...job, rawLog: [...job.rawLog], archivedItems: [...job.archivedItems] };
  }

  /** On an ffmpeg write crash, tests writing a new file to the folder to tell a permission problem
   *  from a file-specific one. An unresolved `%(…)s` dest falls back to the library root. */
  private async diagnoseWriteError(id: string, entry: ItemError, dest: string, libraryRoot?: string) {
    const attempt = this.attempts.get(id);
    const unresolved = /%\(/.test(dest);
    const dir = unresolved && libraryRoot ? libraryRoot : dest;
    const probe = joinPath(dir, `.yt-dlp-gui-write-test-${process.pid}-${Date.now()}`);
    let verdict: string;
    try {
      await fs.writeFile(probe, 'x');
      await fs.unlink(probe);
      verdict = unresolved
        ? `yt-dlp-gui just double-checked and CAN write a new file into your library folder (${dir}) — so this doesn't look like a filesystem/permission problem. (Couldn't test the exact destination folder itself — yt-dlp-gui never saw a real path for this item before the crash.)`
        : `yt-dlp-gui just double-checked and CAN write a new file into that folder — so this isn't a filesystem/permission problem. It looks specific to that one existing file (most likely yt-dlp trying to read and write it at the same time during postprocessing).`;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      verdict = unresolved
        ? `yt-dlp-gui just double-checked and could NOT write a new file into your library folder (${dir}) either (${msg}) — this does look like a real filesystem/permission problem.`
        : `yt-dlp-gui just double-checked and could NOT write a new file into that folder either (${msg}) — this does look like a real filesystem/permission problem, not a yt-dlp flag.`;
    }
    const job = this.jobs.find((j) => j.id === id);
    if (!job || this.attempts.get(id) !== attempt) return; // superseded by a retry/removal since
    entry.message = `${entry.message} ${verdict}`;
    if (job.status === 'err') job.error = summarizeErrors(this.itemErrors.get(id) ?? [entry]);
    this.appendLog(id, `[yt-dlp-gui] ${verdict}`);
    this.emitUpdate();
  }

  /** Kills the job's process, if it has one — whatever the job's status —
   *  along with what it started (its ffmpeg merge/convert step included). */
  private stopProc(id: string): Promise<void> {
    const proc = this.procs.get(id);
    if (!proc) return Promise.resolve();
    this.procs.delete(id);
    return killProcessTree(proc, 'SIGTERM');
  }

  private forget(id: string) {
    this.specs.delete(id);
    this.attempts.delete(id);
    this.itemErrors.delete(id);
    this.itemLabels.delete(id);
    this.resumedDuringPause.delete(id);
  }

  /** The single control each queue row's play/pause/retry icon drives. */
  togglePrimary(id: string) {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) return;
    if (job.status === 'run') {
      job.status = 'paused';
      job.stage = 'paused';
      void this.stopProc(id);
      this.emitUpdate();
      this.pump();
    } else if (job.status === 'wait' && this.globalPause && !this.resumedDuringPause.has(id)) {
      // Held back by Pause all (its row offers "play"): start just this one.
      job.stage = 'queued';
      this.resumedDuringPause.add(id);
      this.emitUpdate();
      this.pump();
    } else if (job.status === 'wait') {
      job.status = 'paused';
      job.stage = 'paused';
      this.resumedDuringPause.delete(id);
      this.emitUpdate();
    } else if (job.status === 'paused' || job.status === 'err') {
      void this.stopProc(id);
      job.status = 'wait';
      job.stage = 'queued';
      job.error = undefined;
      // Resuming one job while Pause all is on is an explicit "run this
      // one", so it gets past the global hold; the rest stay held.
      if (this.globalPause) this.resumedDuringPause.add(id);
      this.emitUpdate();
      this.pump();
    }
  }

  /** Moves a job in the list; pump() starts the first `wait` job, so order sets what runs next. */
  reorderJob(id: string, toIndex: number) {
    const fromIndex = this.jobs.findIndex((j) => j.id === id);
    if (fromIndex === -1 || toIndex < 0 || toIndex >= this.jobs.length || fromIndex === toIndex) return;
    const jobs = this.jobs.slice();
    const [job] = jobs.splice(fromIndex, 1);
    jobs.splice(toIndex, 0, job);
    this.jobs = jobs;
    this.emitUpdate();
    this.pump();
  }

  removeJob(id: string) {
    void this.stopProc(id);
    this.jobs = this.jobs.filter((j) => j.id !== id);
    this.forget(id);
    this.emitUpdate();
    this.pump();
  }

  clearFinished() {
    for (const j of this.jobs) if (j.status === 'done') this.forget(j.id);
    this.jobs = this.jobs.filter((j) => j.status !== 'done');
    this.emitUpdate();
  }

  /** Stops what's running and holds back what's queued, tagging both (see
   *  PAUSED_BY_ALL_STAGE) so resumeAll() can undo exactly this. */
  pauseAll() {
    this.globalPause = true;
    this.resumedDuringPause.clear();
    for (const j of this.jobs) {
      if (j.status === 'run') {
        j.status = 'paused';
        j.stage = PAUSED_BY_ALL_STAGE;
        void this.stopProc(j.id);
      } else if (j.status === 'wait') {
        j.stage = HELD_BY_PAUSE_ALL_STAGE;
      }
    }
    this.emitUpdate();
  }

  /** Undoes pauseAll() only: jobs paused one by one, or created paused by a
   *  batch import's "start later", stay paused. */
  resumeAll() {
    this.globalPause = false;
    this.resumedDuringPause.clear();
    for (const j of this.jobs) {
      if (j.status === 'paused' && j.stage === PAUSED_BY_ALL_STAGE) {
        j.status = 'wait';
        j.stage = 'queued';
      } else if (j.status === 'wait' && j.stage === HELD_BY_PAUSE_ALL_STAGE) {
        j.stage = 'queued';
      }
    }
    this.emitUpdate();
    this.pump();
  }

  get isGloballyPaused() {
    return this.globalPause;
  }
}

/** The History/Archive kind, from the command; the queue icon doesn't tell for batch or playlist jobs. */
function kindFromSpec(spec: DownloadSpec): string {
  if (spec.advanced?.Audio?.extract !== true) return 'Video';
  return spec.presetKey === 'podcast' || spec.ruleKey === 'podcast' ? 'Podcast' : 'Audio';
}

export function historyEntryFromJob(job: QueueJob, spec: DownloadSpec): HistoryEntry {
  return { id: randomUUID(), when: Date.now(), title: job.title, kind: kindFromSpec(spec), dest: job.dest, size: '—', sourceUrl: job.url, videoId: job.videoId };
}

/** The ids this job wrote to archive.txt, kept apart from History so they outlive clearing it.
 *  Per item from "Adding to archive" lines when there are any, else the job's own videoId. */
export function archiveMetaFromJob(job: QueueJob, spec: DownloadSpec): ArchiveMeta[] {
  const kind = kindFromSpec(spec);
  if (job.archivedItems.length) {
    return job.archivedItems.map((it) => ({ videoId: it.videoId, title: it.title, kind, dest: it.dest, sourceUrl: job.url, addedAt: Date.now() }));
  }
  if (job.videoId) {
    return [{ videoId: job.videoId, title: job.title, kind, dest: job.dest, sourceUrl: job.url, addedAt: Date.now() }];
  }
  return [];
}
