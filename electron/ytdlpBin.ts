// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { spawn, ChildProcess, type SpawnOptionsWithoutStdio } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { formatBytes, formatCount, formatDuration, formatUploadDate, parseEtaSeconds, parseHumanRate } from '../shared/format';
import { archivePath } from '../shared/commandBuilder';
import { isPlaylistUrl, isMixRadioUrl } from '../shared/url';
import type { ResolvedMeta } from '../shared/types';

export { isPlaylistUrl, isMixRadioUrl };

// Every yt-dlp run passes this: the argv yt-dlp-gui builds is the whole command, so yt-dlp's user config
// must not add to it or override a per-download "None"/"Off" that has no flag.
const IGNORE_CONFIG = '--ignore-config';

// YouTube's "Private video. Sign in if you've been granted access…" mentions sign-in and cookies too,
// but cookies rarely help with it.
const PRIVATE_VIDEO_RE = /private video|video is private/i;

// On POSIX each yt-dlp run leads its own process group, so killProcessTree also stops its children:
// a signal to yt-dlp's pid alone leaves ffmpeg or a PyInstaller build's real Python process running.
const SPAWN_OPTS: SpawnOptionsWithoutStdio = { detached: process.platform !== 'win32' };

/** Stops a yt-dlp process and everything it started. Resolves once the kill is sent (on Windows, once
 *  taskkill has finished: it is our child, so quitting earlier could cut it off). */
export function killProcessTree(proc: ChildProcess, signal: NodeJS.Signals = 'SIGTERM'): Promise<void> {
  const pid = proc.pid;
  if (pid === undefined) {
    proc.kill(signal); // never started (or a stand-in without a pid)
    return Promise.resolve();
  }
  if (process.platform === 'win32') {
    return new Promise((resolve) => {
      const tk = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      tk.on('error', () => {
        proc.kill(signal);
        resolve();
      });
      tk.on('close', (code) => {
        if (code !== 0) proc.kill(signal);
        resolve();
      });
    });
  }
  try {
    process.kill(-pid, signal);
  } catch {
    proc.kill(signal); // no such group: it was spawned some other way, or is already gone
  }
  return Promise.resolve();
}

function run(bin: string, args: string[], timeoutMs = 25_000): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const p = spawn(bin, args, SPAWN_OPTS);
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    // Answers right away with what has been printed so far, rather than on
    // 'close', which a straggling grandchild holding the pipe open can delay.
    const timer = setTimeout(() => {
      timedOut = true;
      void killProcessTree(p, 'SIGKILL');
      resolve({ code: null, stdout, stderr, timedOut });
    }, timeoutMs);
    p.stdout.on('data', (d) => (stdout += d.toString()));
    p.stderr.on('data', (d) => (stderr += d.toString()));
    p.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr || String(e), timedOut });
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

export async function getVersion(bin: string): Promise<string | null> {
  const { code, stdout } = await run(bin, ['--version'], 8000);
  return code === 0 ? stdout.trim() : null;
}

async function readArchiveIds(libraryRoot: string): Promise<Set<string>> {
  try {
    const raw = await fs.readFile(archivePath(libraryRoot), 'utf8');
    const ids = new Set<string>();
    for (const line of raw.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2) ids.add(parts[1]);
    }
    return ids;
  } catch {
    return new Set();
  }
}

export async function countArchiveIds(libraryRoot: string): Promise<number> {
  return (await readArchiveIds(libraryRoot)).size;
}

export async function listArchiveEntries(libraryRoot: string): Promise<{ extractor: string; id: string }[]> {
  try {
    const raw = await fs.readFile(archivePath(libraryRoot), 'utf8');
    const out: { extractor: string; id: string }[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2) out.push({ extractor: parts[0], id: parts[1] });
    }
    return out;
  } catch {
    return [];
  }
}

/** Resolves the site's own video id for a URL, so History can find its archive.txt line. */
export async function getVideoId(bin: string, url: string): Promise<string | null> {
  const { code, stdout } = await run(
    bin,
    [IGNORE_CONFIG, '--get-id', '--no-warnings', '--no-download-archive', '--flat-playlist', '--playlist-items', '1', url],
    20_000,
  );
  if (code !== 0) return null;
  const id = stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  return id || null;
}

/** Predicts the output filename without downloading (argv url last; only the first line is read), or null.
 *  It is the pre-postprocessing name (Title.webm for a later Title.opus), so callers compare by stem. */
export async function predictFilename(bin: string, argv: string[], timeoutMs = 20_000): Promise<string | null> {
  const url = argv.at(-1);
  if (!url) return null;
  const { code, stdout } = await run(
    bin,
    [...argv.slice(0, -1), '--skip-download', '--no-warnings', '--print', 'filename', url],
    timeoutMs,
  );
  if (code !== 0) return null;
  const line = stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
  return line || null;
}

/** Output paths for the given ids as a playlist download (argv ends in the playlist URL) names them,
 *  so %(playlist)s and similar fields resolve; on timeout, the paths printed so far. */
export async function predictPlaylistFilenames(
  bin: string, argv: string[], ids: string[], positions?: string, timeoutMs = 60_000,
): Promise<Map<string, string>> {
  const url = argv.at(-1);
  const out = new Map<string, string>();
  if (!url || !ids.length) return out;
  const pattern = ids.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const args = [...argv.slice(0, -1), '--skip-download', '--no-warnings', '--match-filters', `id~='^(?:${pattern})$'`];
  if (positions) args.push('--playlist-items', positions);
  args.push('--print', '%(id)s\t%(filename)s', url);
  const { stdout } = await run(bin, args, timeoutMs);
  const wanted = new Set(ids);
  for (const line of stdout.slice(0, stdout.lastIndexOf('\n') + 1).split(/\r?\n/)) {
    const tab = line.indexOf('\t');
    const id = line.slice(0, tab);
    if (tab > 0 && wanted.has(id)) out.set(id, line.slice(tab + 1).trim());
  }
  return out;
}

/** The ordered video ids a URL (and optional --playlist-items range) will touch; accessArgs is lookupArgs().
 *  On timeout, returns the ids listed so far, which are the ones a download reaches first. */
export async function listVideoIds(bin: string, url: string, playlistItems?: string, accessArgs: string[] = [], timeoutMs = 60_000): Promise<string[]> {
  const args = [IGNORE_CONFIG, '--flat-playlist', '--no-warnings', '--print', 'id', ...accessArgs];
  if (playlistItems) args.push('--playlist-items', playlistItems);
  args.push(url);
  const { code, stdout, timedOut } = await run(bin, args, timeoutMs);
  if (timedOut) {
    // Only whole lines: the kill may have landed in the middle of one.
    const complete = stdout.slice(0, stdout.lastIndexOf('\n') + 1);
    return complete.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  }
  if (code !== 0) return [];
  return stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

/** Appends the ids archive.txt doesn't have yet, without rewriting the file. */
export async function appendArchiveIds(libraryRoot: string, ids: string[], extractor = 'youtube'): Promise<void> {
  if (!ids.length) return;
  const known = new Set((await listArchiveEntries(libraryRoot)).map((e) => e.id));
  const toAdd = ids.filter((id) => !known.has(id));
  if (!toAdd.length) return;
  await fs.appendFile(archivePath(libraryRoot), toAdd.map((id) => `${extractor} ${id}`).join('\n') + '\n', 'utf8');
}

/** Drops the archive.txt lines for the given ids (any extractor). Returns how many lines were dropped. */
export async function removeIdsFromArchive(libraryRoot: string, ids: string[]): Promise<number> {
  const idSet = new Set(ids);
  if (!idSet.size) return 0;
  let raw: string;
  try {
    raw = await fs.readFile(archivePath(libraryRoot), 'utf8');
  } catch {
    return 0;
  }
  const lines = raw.split(/\r?\n/);
  let removed = 0;
  const kept = lines.filter((line) => {
    const parts = line.trim().split(/\s+/);
    const matches = parts.length >= 2 && idSet.has(parts[1]);
    if (matches) removed++;
    return !matches;
  });
  if (removed > 0) await fs.writeFile(archivePath(libraryRoot), kept.join('\n'), 'utf8');
  return removed;
}

export async function clearArchiveFile(libraryRoot: string): Promise<void> {
  try {
    await fs.unlink(archivePath(libraryRoot));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
}

export type ProbeResult = { ok: true; meta: ResolvedMeta } | { ok: false; error: string };

/** `accessArgs` is lookupArgs(settings.access): with --ignore-config this is
 *  the only way Settings cookies/proxy/etc. reach the lookup. */
export async function probeUrl(bin: string, url: string, libraryRoot: string, accessArgs: string[] = []): Promise<ProbeResult> {
  const playlist = isPlaylistUrl(url);
  const args = [
    IGNORE_CONFIG, '-J', '--no-warnings',
    // Looking a link up must not depend on whether it was already downloaded.
    '--no-download-archive',
    ...accessArgs,
    // A Mix/Radio link (list=RD…) usually resolves like any other playlist; see isMixRadioUrl.
    '--flat-playlist', '--playlist-items', playlist ? '1-500' : '1',
  ];
  args.push(url);
  // Enumerating a large playlist takes much longer than a single video, even with --flat-playlist.
  const { code, stdout, stderr, timedOut } = await run(bin, args, playlist ? 120_000 : 45_000);
  if (code !== 0) {
    const friendly = timedOut
      ? (playlist
          ? "This playlist took too long for yt-dlp-gui to fully enumerate (large playlists can take a while) — try again, or open just one video from it first to confirm the link itself is fine."
          : 'yt-dlp took too long to respond — try again.')
      : PRIVATE_VIDEO_RE.test(stderr) ? 'This video is private — only the uploader and accounts they shared it with can watch it.'
      : /sign in|cookies/i.test(stderr) ? 'This video needs sign-in — set cookies in Settings → Access & network, or per-download in Advanced → Network.'
      : /unsupported url|no extractor/i.test(stderr) ? "yt-dlp-gui (via yt-dlp) doesn't recognise this link."
      : stderr.split('\n').find((l) => l.trim()) || 'yt-dlp could not resolve this link.';
    return { ok: false, error: friendly };
  }
  let data: any;
  try {
    data = JSON.parse(stdout);
  } catch {
    return { ok: false, error: 'yt-dlp returned something yt-dlp-gui could not parse.' };
  }
  if (!data || typeof data !== 'object') {
    return { ok: false, error: "yt-dlp didn't return any info for this link." };
  }

  const site = data.extractor_key || data.ie_key || 'web';

  if (data._type === 'playlist' || Array.isArray(data.entries)) {
    const entries: any[] = Array.isArray(data.entries) ? data.entries : [];
    const archiveIds = await readArchiveIds(libraryRoot);
    const newCount = entries.filter((e) => e?.id && !archiveIds.has(String(e.id))).length;
    const totalDuration = entries.reduce((acc, e) => acc + (Number(e?.duration) || 0), 0);
    const meta: ResolvedMeta = {
      kind: 'playlist',
      url,
      title: data.title || 'Playlist',
      uploader: data.uploader || data.channel || 'Unknown uploader',
      site,
      count: entries.length,
      totalLabel: totalDuration ? `${entries.length} items · ${formatDuration(totalDuration)}` : `${entries.length} items`,
      totalDurationSec: totalDuration,
      newCount,
    };
    return { ok: true, meta };
  }

  const formats: any[] = Array.isArray(data.formats) ? data.formats : [];
  const audioOnly = formats.filter((f) => f.vcodec === 'none' && f.acodec && f.acodec !== 'none');
  const bestAudio = [...audioOnly].sort((a, b) => (b.abr || 0) - (a.abr || 0))[0];
  const videoFormats = formats.filter((f) => f.vcodec && f.vcodec !== 'none');
  const bestVideo =
    videoFormats.filter((f) => (f.height || 0) <= 1080).sort((a, b) => (b.height || 0) - (a.height || 0))[0] ||
    [...videoFormats].sort((a, b) => (b.height || 0) - (a.height || 0))[0];
  const sizeOf = (f: any) => f?.filesize || f?.filesize_approx || 0;
  const archiveIds = await readArchiveIds(libraryRoot);
  const notes: string[] = [];
  if (bestAudio) notes.push(`${bestAudio.acodec} ${bestAudio.abr ? Math.round(bestAudio.abr) + 'k' : ''} available`.trim());
  notes.push(Array.isArray(data.chapters) && data.chapters.length ? `${data.chapters.length} chapters` : 'chapters: none');
  const thumb = Array.isArray(data.thumbnails) ? data.thumbnails[data.thumbnails.length - 1] : null;
  if (thumb?.width && thumb?.height) notes.push(`cover art ${thumb.width}×${thumb.height}`);
  const alreadyInArchive = !!(data.id && archiveIds.has(String(data.id)));

  const meta: ResolvedMeta = {
    kind: 'single',
    url,
    title: data.title || 'Untitled',
    uploader: data.uploader || data.channel || data.extractor_key || 'Unknown',
    site,
    date: formatUploadDate(data.upload_date),
    views: formatCount(Number(data.view_count) || 0),
    duration: formatDuration(Number(data.duration) || 0),
    notes,
    alreadyInArchive,
    videoId: data.id ? String(data.id) : undefined,
    formats: [
      { label: 'Best audio only', code: bestAudio ? `${bestAudio.format_id} · ${bestAudio.acodec}` : 'not offered', size: formatBytes(sizeOf(bestAudio)) },
      { label: 'Best audio, converted', code: '-x --audio-format opus', size: formatBytes(sizeOf(bestAudio)) },
      { label: 'Best video + audio', code: bestVideo ? `${bestVideo.format_id}+${bestAudio?.format_id || 'ba'} · ${bestVideo.height}p` : 'not offered', size: formatBytes(sizeOf(bestVideo) + sizeOf(bestAudio)) },
    ],
  };
  return { ok: true, meta };
}

export interface ProgressUpdate {
  pct?: number;
  speedMBs?: number;
  etaSeconds?: number;
  stage?: string;
  fragments?: string;
  error?: string;
  isCookiesError?: boolean;
  /** ffmpeg "couldn't write the output file" on a repeat download; triggers the on-the-spot check in
   *  QueueManager.diagnoseWriteError. */
  isFfmpegWriteError?: boolean;
  itemIndex?: number;
  itemCount?: number;
  /** A path yt-dlp is writing: a "[download] Destination:" part file, or the merge/extract/remux result.
   *  Whichever came last names the item. */
  destination?: string;
  /** yt-dlp just wrote this id to archive.txt — see parseProgressLine. */
  archivedEntry?: { extractor: string; id: string };
}

const STAGE_TAGS: Record<string, string> = {
  Merger: 'merging video + audio',
  ExtractAudio: 'extracting audio',
  EmbedThumbnail: 'embedding cover art',
  Metadata: 'writing tags',
  SponsorBlock: 'removing sponsor segments',
  VideoRemuxer: 'remuxing container',
  VideoConvertor: 're-encoding video',
  SubtitlesConvertor: 'converting subtitles',
  EmbedSubtitle: 'embedding subtitles',
  FixupM3u8: 'finishing up',
  FFmpegConcat: 'joining fragments',
};

export function parseProgressLine(line: string): ProgressUpdate | null {
  const l = line.trim();
  if (!l) return null;

  const item = /Downloading item (\d+) of (\d+)/.exec(l);
  if (item) return { itemIndex: Number(item[1]), itemCount: Number(item[2]), stage: `item ${item[1]} of ${item[2]}` };

  if (/^\[download\].*has already been recorded in the archive/.test(l)) {
    return { pct: 100, stage: 'already in your archive — skipped' };
  }
  const already = /^\[download\] (.+) has already been downloaded/.exec(l);
  if (already) {
    const destination = already[1] === 'The file' ? undefined : already[1];
    return { pct: 100, stage: 'file already exists on disk — skipped', ...(destination ? { destination } : {}) };
  }

  // Printed once per fully processed video (each playlist item too); keeps archive metadata in step.
  // Logged via write_debug with a tag that varies by version ([debug]/[info]), so match the message.
  const archived = /Adding to archive:\s+(\S+)\s+(\S+)\s*$/.exec(l);
  if (archived) return { archivedEntry: { extractor: archived[1], id: archived[2] } };

  // A fragmented (HLS/DASH) download appends "(frag 3/40)" to its progress lines.
  const fragMatch = /\(frag (\d+)(?:\/(\d+))?\)/.exec(l);
  const frag = fragMatch ? `frag ${fragMatch[1]}${fragMatch[2] ? '/' + fragMatch[2] : ''}` : '';

  const dl = /^\[download\]\s+([\d.]+)% of\s+~?\s*([\d.]+\w+)(?:\s+at\s+([\d.]+\w+\/s|Unknown speed))?(?:\s+ETA\s+(\S+))?/.exec(l);
  if (dl) {
    return {
      pct: parseFloat(dl[1]),
      speedMBs: dl[3] && dl[3] !== 'Unknown speed' ? parseHumanRate(dl[3]) : undefined,
      etaSeconds: dl[4] ? parseEtaSeconds(dl[4]) : undefined,
      fragments: [dl[2] ? `of ${dl[2]}` : '', frag].filter(Boolean).join(' · ') || undefined,
    };
  }

  // Total size unknown (live streams, some HLS): "[download]   5.00MiB at 1.20MiB/s (00:00:04)".
  const unsized = /^\[download\]\s+([\d.]+\w+)\s+at\s+([\d.]+\w+\/s)?/.exec(l);
  if (unsized) {
    return {
      speedMBs: unsized[2] ? parseHumanRate(unsized[2]) : undefined,
      fragments: [`${unsized[1]} so far`, frag].filter(Boolean).join(' · '),
    };
  }

  // The transfer itself is about to start; progress lines that follow carry
  // no stage of their own, so this is what the row shows while it runs.
  const dest = /^\[download\] Destination:\s*(.+)$/.exec(l);
  if (dest) return { stage: 'downloading', destination: dest[1] };

  if (/^\[download\]\s+100%/.test(l)) return { pct: 100 };

  // The final file's path, from the step that produces it; the per-format "Destination:" parts above
  // (Title.f399.mp4, Title.f251.webm) are never the merge, -x or remux result.
  const finalPath =
    /^\[Merger\] Merging formats into "(.+)"$/.exec(l) ??
    /^\[ExtractAudio\] Destination:\s*(.+)$/.exec(l) ??
    // Greedy: the path may itself contain "; ", yt-dlp's reason never does.
    /^\[ExtractAudio\] Not converting audio (.+); /.exec(l) ??
    /^\[(?:VideoRemuxer|VideoConvertor)\] .*; Destination:\s*(.+)$/.exec(l) ??
    /^\[(?:VideoRemuxer|VideoConvertor)\] Not \w+ media file "(.+)"; /.exec(l);

  const tag = /^\[(\w+)\]/.exec(l);
  if (tag && STAGE_TAGS[tag[1]]) {
    return finalPath ? { stage: STAGE_TAGS[tag[1]], destination: finalPath[1] } : { stage: STAGE_TAGS[tag[1]] };
  }

  const err = /^ERROR:\s*(.+)$/.exec(l);
  if (err) {
    const msg = err[1];
    const isFfmpegWriteError = /error opening output files/i.test(msg);
    const isPrivate = PRIVATE_VIDEO_RE.test(msg);
    const isCookiesError = !isPrivate && /sign in|cookies/i.test(msg);
    const friendly =
      isPrivate ? 'private video — only the uploader and accounts they shared it with can watch it'
      : isCookiesError ? 'sign-in required — cookies not found'
      : isFfmpegWriteError
        ? `ffmpeg couldn't write the output file (${msg.slice(0, 100)}) — open this job's log for the full ffmpeg output.`
        : msg.slice(0, 140);
    return { error: friendly, isCookiesError, isFfmpegWriteError };
  }

  return null;
}

export interface SpawnedDownload {
  proc: ChildProcess;
}

/** What one line of output, from either stream, means for the job. Only `ERROR:` lines (or a non-zero exit,
 *  handled by the caller) mark a failure, not e.g. --verbose's "[debug] Encodings: ... error utf-8" line. */
export function classifyLine(line: string, _isErr: boolean): ProgressUpdate | null {
  return parseProgressLine(line);
}

/** `onExit` runs exactly once: with the exit code (or killing signal), or with `error` if the process never
 *  ran. Stop it with killProcessTree, so its ffmpeg step stops with it. */
export function spawnDownload(
  bin: string,
  argv: string[],
  onUpdate: (u: ProgressUpdate) => void,
  onExit: (code: number | null, signal: NodeJS.Signals | null, error?: Error) => void,
  onLine?: (line: string, isErr: boolean) => void,
): SpawnedDownload {
  const proc = spawn(bin, [...argv, '--newline', '--no-color', '--no-warnings', '--verbose'], SPAWN_OPTS);
  // Separate buffers per stream, so a partial line from one is never joined with a chunk from the other.
  let outBuf = '';
  let errBuf = '';
  const feed = (chunk: Buffer, isErr: boolean) => {
    const bufIn = isErr ? errBuf : outBuf;
    const combined = bufIn + chunk.toString();
    const lines = combined.split(/\r?\n/);
    if (isErr) errBuf = lines.pop() ?? '';
    else outBuf = lines.pop() ?? '';
    for (const line of lines) {
      onLine?.(line, isErr);
      const u = classifyLine(line, isErr);
      if (u) onUpdate(u);
    }
  };
  proc.stdout?.on('data', (d) => feed(d, false));
  proc.stderr?.on('data', (d) => feed(d, true));
  // Without an 'error' listener a failed spawn throws in the main process,
  // and 'close' may or may not follow it — hence the once-guard.
  let exited = false;
  const exit = (code: number | null, signal: NodeJS.Signals | null, error?: Error) => {
    if (exited) return;
    exited = true;
    onExit(code, signal, error);
  };
  proc.on('error', (e) => exit(null, null, e));
  proc.on('close', (code, signal) => exit(code, signal));
  return { proc };
}
