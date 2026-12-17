// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { parseProgressLine, classifyLine } from '../electron/ytdlpBin';

describe('parseProgressLine', () => {
  it('parses a standard download progress line', () => {
    const u = parseProgressLine('[download]  45.2% of   10.00MiB at    1.20MiB/s ETA 00:07');
    expect(u?.pct).toBeCloseTo(45.2);
    expect(u?.speedMBs).toBeCloseTo(1.2, 1);
    expect(u?.etaSeconds).toBe(7);
  });

  it('parses a postprocessing stage line', () => {
    expect(parseProgressLine('[Merger] Merging formats into "x.mp4"')?.stage).toBe('merging video + audio');
    expect(parseProgressLine('[ExtractAudio] Destination: x.opus')?.stage).toBe('extracting audio');
  });

  it('parses an item-of-playlist line', () => {
    const u = parseProgressLine('[download] Downloading item 3 of 12');
    expect(u).toEqual({ itemIndex: 3, itemCount: 12, stage: 'item 3 of 12' });
  });

  it('captures the destination path for title/folder upgrades', () => {
    const u = parseProgressLine('[download] Destination: /home/user/yt-dlp-gui/Music/Radiohead/Nude.opus');
    expect(u?.destination).toBe('/home/user/yt-dlp-gui/Music/Radiohead/Nude.opus');
  });

  // Progress lines carry no stage of their own, so whatever the Destination
  // line sets is what the queue row shows for the whole transfer.
  it('labels the transfer "downloading", not "starting"', () => {
    expect(parseProgressLine('[download] Destination: /lib/Nude.f251.webm')?.stage).toBe('downloading');
  });

  it("takes the final file's path from the merge / extract / remux / convert step", () => {
    expect(parseProgressLine('[Merger] Merging formats into "/lib/My Clip.webm"')?.destination).toBe('/lib/My Clip.webm');
    expect(parseProgressLine('[ExtractAudio] Destination: /lib/My Clip.opus')?.destination).toBe('/lib/My Clip.opus');
    expect(parseProgressLine('[ExtractAudio] Not converting audio /lib/My Clip.opus; file is already in target format opus')?.destination).toBe('/lib/My Clip.opus');
    // "; " inside the path itself: the reason after the last one never contains it.
    expect(parseProgressLine('[ExtractAudio] Not converting audio /lib/Music/A; B.opus; file is already in target format opus')?.destination).toBe('/lib/Music/A; B.opus');
    expect(parseProgressLine('[ExtractAudio] Not converting audio /lib/Music/A; B.m4a; the file is already in a common audio format')?.destination).toBe('/lib/Music/A; B.m4a');
    const remux = parseProgressLine('[VideoRemuxer] Remuxing video from webm to mp4; Destination: /lib/My Clip.mp4');
    expect(remux).toEqual({ stage: 'remuxing container', destination: '/lib/My Clip.mp4' });
    expect(parseProgressLine('[VideoRemuxer] Not remuxing media file "/lib/My Clip.mp4"; already is in target format mp4')?.destination).toBe('/lib/My Clip.mp4');
    expect(parseProgressLine('[VideoConvertor] Converting video from webm to mp4; Destination: /lib/My Clip.mp4')?.destination).toBe('/lib/My Clip.mp4');
    expect(parseProgressLine('[Metadata] Adding metadata to "/lib/My Clip.mp4"')?.destination).toBeUndefined();
  });

  it('reads speed from an unknown-size progress line and fragment counts from a fragmented one', () => {
    const live = parseProgressLine('[download]    5.00MiB at    1.20MiB/s (00:00:04)');
    expect(live?.speedMBs).toBeCloseTo(1.2, 1);
    expect(live?.fragments).toBe('5.00MiB so far');
    const hls = parseProgressLine('[download]  12.5% of ~  80.00MiB at    2.00MiB/s ETA 00:35 (frag 5/40)');
    expect(hls?.pct).toBeCloseTo(12.5);
    expect(hls?.fragments).toBe('of 80.00MiB · frag 5/40');
  });

  it('remembers which file an "already downloaded" line was about', () => {
    expect(parseProgressLine('[download] /lib/Nude.opus has already been downloaded')?.destination).toBe('/lib/Nude.opus');
    expect(parseProgressLine('[download] The file has already been downloaded')?.destination).toBeUndefined();
  });

  it('turns a sign-in error into a friendly message', () => {
    const u = parseProgressLine('ERROR: [youtube] abc123: Sign in to confirm your age');
    expect(u?.error).toMatch(/sign-in required/);
  });

  it('does not call a private video a cookies problem, even though its message mentions both', () => {
    const u = parseProgressLine(
      "ERROR: [youtube] abc123: Private video. Sign in if you've been granted access to this video. Use --cookies-from-browser or --cookies for the authentication.",
    );
    expect(u?.error).toMatch(/private video/);
    expect(u?.isCookiesError).toBe(false);
    const bot = parseProgressLine("ERROR: [youtube] abc123: Sign in to confirm you're not a bot. Use --cookies-from-browser or --cookies for the authentication.");
    expect(bot?.isCookiesError).toBe(true);
  });

  it('points an ffmpeg output-writing error at the job log and flags it for the on-the-spot write-permission check', () => {
    const u = parseProgressLine('ERROR: Postprocessing: Error opening output files: Invalid argument');
    expect(u?.error).toMatch(/log/i);
    expect(u?.isCookiesError).toBeFalsy();
    expect(u?.isFfmpegWriteError).toBe(true);
  });

  it('flags an already-archived skip instead of leaving it looking like a normal completed download', () => {
    const u = parseProgressLine('[download] abc123: has already been recorded in the archive');
    expect(u?.pct).toBe(100);
    expect(u?.stage).toMatch(/already in your archive/);
  });

  it('flags a file that already exists on disk', () => {
    const u = parseProgressLine('[download] /home/user/yt-dlp-gui/Music/x.opus has already been downloaded');
    expect(u?.stage).toMatch(/already exists/);
  });

  it('picks up yt-dlp\'s own "Adding to archive" line, per video — the only per-item signal a playlist/channel job has', () => {
    const u = parseProgressLine('[debug] Adding to archive: youtube esND3vpikGs');
    expect(u?.archivedEntry).toEqual({ extractor: 'youtube', id: 'esND3vpikGs' });
  });

  it('ignores blank lines and unrecognised chatter', () => {
    expect(parseProgressLine('')).toBeNull();
    expect(parseProgressLine('   ')).toBeNull();
    expect(parseProgressLine('[youtube] Extracting URL')).toBeNull();
  });
});

describe('classifyLine', () => {
  // --verbose prints this line on every run; treating it as an error would mark a
  // successful download as failed.
  it('never flags the --verbose "error utf-8 (No ANSI)" encodings line as an error, on either stream', () => {
    const line = '[debug] Encodings: locale UTF-8, fs utf-8, pref UTF-8, out utf-8 (No ANSI), error utf-8 (No ANSI), screen utf-8 (No ANSI)';
    expect(classifyLine(line, true)).toBeNull();
    expect(classifyLine(line, false)).toBeNull();
  });

  it('still reports a real ERROR: line from either stream', () => {
    const u = classifyLine('ERROR: [youtube] abc123: Sign in to confirm your age', true);
    expect(u?.error).toMatch(/sign-in required/);
  });
});
