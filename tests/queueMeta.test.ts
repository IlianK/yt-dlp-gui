// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { archiveMetaFromJob, historyEntryFromJob, titleFromPath } from '../electron/queue';
import { builtinPresets, builtinRules } from '@shared/defaults';
import type { DownloadSpec, QueueJob } from '@shared/types';

const preset = builtinPresets().find((p) => p.key === 'music')!;
const rule = builtinRules().find((r) => r.key === preset.ruleKey)!;

function specFor(overrides: Partial<DownloadSpec> = {}): DownloadSpec {
  return {
    url: 'https://www.youtube.com/playlist?list=PLabc',
    isPlaylist: true,
    presetKey: preset.key,
    ruleKey: rule.key,
    tokens: rule.tokens,
    extras: preset.extras,
    advanced: preset.advanced,
    fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: false },
    libraryRoot: '/home/user/yt-dlp-gui',
    ...overrides,
  };
}

function jobFor(overrides: Partial<QueueJob> = {}): QueueJob {
  return {
    id: 'job1', url: 'https://www.youtube.com/playlist?list=PLabc', title: 'Last Item', icon: 'ph-queue',
    status: 'done', pct: 100, speedMBs: 0, etaSeconds: 0, dest: '/home/user/yt-dlp-gui/Music/Last/',
    stage: 'in your library', fragments: '', presetLabel: 'Music', createdAt: Date.now(),
    rawLog: [], archivedItems: [],
    ...overrides,
  };
}

describe('archiveMetaFromJob', () => {
  it('produces one entry per video for a playlist/channel job — not just one for the whole job', () => {
    const job = jobFor({
      archivedItems: [
        { videoId: 'aaa111', title: 'First Song', dest: '/home/user/yt-dlp-gui/Music/First/' },
        { videoId: 'bbb222', title: 'Second Song', dest: '/home/user/yt-dlp-gui/Music/Second/' },
      ],
    });
    const metas = archiveMetaFromJob(job, specFor());
    expect(metas).toHaveLength(2);
    expect(metas.map((m) => m.videoId)).toEqual(['aaa111', 'bbb222']);
    expect(metas[0].title).toBe('First Song');
    expect(metas[1].dest).toBe('/home/user/yt-dlp-gui/Music/Second/');
  });

  it('falls back to the job\'s own videoId for a plain single download with no per-item lines', () => {
    const job = jobFor({ videoId: 'esND3vpikGs', archivedItems: [] });
    const metas = archiveMetaFromJob(job, specFor({ isPlaylist: false }));
    expect(metas).toEqual([{ videoId: 'esND3vpikGs', title: 'Last Item', kind: 'Audio', dest: job.dest, sourceUrl: job.url, addedAt: expect.any(Number) }]);
  });

  it('produces nothing when neither per-item data nor a job videoId is known', () => {
    expect(archiveMetaFromJob(jobFor(), specFor())).toEqual([]);
  });
});

describe('historyEntryFromJob', () => {
  it('still summarizes a playlist job as one history row, on the last item it saw', () => {
    const job = jobFor({ videoId: undefined });
    const entry = historyEntryFromJob(job, specFor());
    expect(entry.title).toBe('Last Item');
    expect(entry.kind).toBe('Audio');
  });

  // Batch-import, playlist and "Archive channel" icons say nothing about video vs audio.
  it('derives the kind from the spec, whatever icon the job has', () => {
    const presetSpec = (key: string) => {
      const p = builtinPresets().find((x) => x.key === key)!;
      return specFor({ presetKey: p.key, ruleKey: p.ruleKey, extras: p.extras, advanced: p.advanced });
    };
    expect(historyEntryFromJob(jobFor({ icon: 'ph-archive' }), presetSpec('archive')).kind).toBe('Video');
    expect(historyEntryFromJob(jobFor({ icon: 'ph-link-simple' }), presetSpec('video')).kind).toBe('Video');
    expect(historyEntryFromJob(jobFor({ icon: 'ph-link-simple' }), presetSpec('music')).kind).toBe('Audio');
    expect(historyEntryFromJob(jobFor({ icon: 'ph-queue' }), presetSpec('podcast')).kind).toBe('Podcast');
  });
});

describe('titleFromPath', () => {
  it("drops the extension and the per-format part suffix of a merge's pieces", () => {
    expect(titleFromPath('/lib/Video/My Clip.f399.mp4')).toBe('My Clip');
    expect(titleFromPath('/lib/Video/My Clip.f251.webm')).toBe('My Clip');
    expect(titleFromPath('/lib/Video/My Clip.fhls-1080p.mp4')).toBe('My Clip');
    expect(titleFromPath('/lib/Video/My Clip.webm')).toBe('My Clip');
  });

  it('keeps a title that merely ends in a ".f…" word', () => {
    expect(titleFromPath('/lib/Music/Mr. Blue Sky.opus')).toBe('Mr. Blue Sky');
    expect(titleFromPath('/lib/Music/Live at the Roxy.final.opus')).toBe('Live at the Roxy.final');
  });
});

describe('titleFromPath and the id suffix', () => {
  it('drops the video-id suffix of the built-in rules but keeps real bracketed text', () => {
    expect(titleFromPath('/lib/Video/Ch/2025/Weekly Livestream [dQw4w9WgXcQ].webm')).toBe('Weekly Livestream');
    expect(titleFromPath('/lib/Music/A/B/Song [Remastered].opus')).toBe('Song [Remastered]');
  });
});
