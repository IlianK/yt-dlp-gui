// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { defaultAdvancedState } from './fields';
import type { AdvancedState, BehaviourFlag, LibraryRule, Preset, PlaylistMode } from './types';

export const APP_VERSION = '0.1.0';
export const MAX_PARALLEL_SLOTS = 3;

export interface ExtraDef {
  key: string;
  label: string;
  icon: string;
  args: string[];
  note: string;
}

/** "After download" chips, applied on top of the preset and Advanced tabs. `dupe` has no args: it mirrors
 *  the archive file flag. `cover` and `sub` are the only switches for their flags. */
export const EXTRAS: ExtraDef[] = [
  { key: 'cover', label: 'Cover art', icon: 'ph-image-square', args: ['--embed-thumbnail'], note: 'writes the artwork into the file' },
  { key: 'tags', label: 'Tag editor', icon: 'ph-tag', args: ['--embed-metadata'], note: 'artist / album / track written as real tags' },
  { key: 'chapters', label: 'Split chapters', icon: 'ph-scissors', args: ['--split-chapters'], note: 'one file per chapter' },
  { key: 'lyrics', label: 'Lyrics', icon: 'ph-quotes', args: ['--write-subs', '--convert-subs', 'lrc'], note: 'subtitle track saved as an .lrc lyric file' },
  { key: 'dupe', label: 'Skip duplicates', icon: 'ph-copy-simple', args: [], note: 'ids already in the archive are skipped' },
  { key: 'm3u', label: 'Add to m3u', icon: 'ph-playlist', args: ['--write-playlist-metafiles'], note: 'keeps a playlist file next to the tracks' },
  // No args: an alias for Advanced → Segments → "Remove SponsorBlock segments", which picks the categories.
  { key: 'sponsor', label: 'Strip sponsors', icon: 'ph-prohibit', args: [], note: 'SponsorBlock segments removed — pick which categories in Advanced → Segments' },
  // No --sub-langs here: Advanced → Subs → "Languages offered" picks the language per download.
  { key: 'sub', label: 'Subtitles', icon: 'ph-closed-captioning', args: ['--write-subs', '--embed-subs'], note: 'subs fetched and muxed into the file, in whatever language Advanced → Subs is set to' },
];

export const PALETTE_TOKENS = [
  '%(artist)s', '%(album)s', '%(title)s', '%(track_number)s', '%(uploader)s', '%(playlist)s',
  '%(playlist_index)s', '%(upload_date)s', '%(upload_date>%Y)s', '%(release_year)s', '%(id)s',
  '%(resolution)s', '%(genre)s',
];

/** Sample values for the filename preview until a resolved video supplies metadata, keyed by exact token
 *  text. builtinRules uses fallback tokens because yt-dlp writes "NA" for missing fields like `artist`. */
export const SAMPLE_VALUES: Record<string, string> = {
  '%(artist)s': 'Artist Name', '%(album)s': 'Album Title', '%(title)s': 'Video Title', '%(track_number)s': '03',
  '%(uploader)s': 'Channel Name', '%(upload_date)s': '20260814', '%(upload_date>%Y)s': '2026',
  '%(playlist)s': 'Playlist Title', '%(playlist_index)s': '07', '%(release_year)s': '2026',
  '%(id)s': 'VIDEO_ID', '%(resolution)s': '1080p', '%(genre)s': 'Genre',
  '%(artist,creator,uploader)s': 'Artist Name', '%(album,playlist_title|Singles)s': 'Album Title',
  '%(series,playlist_title|Podcast)s': 'Show Name',
};

export function builtinRules(): LibraryRule[] {
  return [
    { key: 'music', label: 'Music', icon: 'ph-vinyl-record', removable: false, tokens: ['Music', '%(artist,creator,uploader)s', '%(album,playlist_title|Singles)s', '%(title)s'] },
    { key: 'video', label: 'Video', icon: 'ph-film-slate', removable: false, tokens: ['Video', '%(uploader)s', '%(upload_date>%Y)s', '%(title)s [%(id)s]'] },
    { key: 'podcast', label: 'Podcasts', icon: 'ph-microphone', removable: false, tokens: ['Podcasts', '%(series,playlist_title|Podcast)s', '%(upload_date)s - %(title)s [%(id)s]'] },
  ];
}

function advOverride(base: AdvancedState, patch: Partial<{ [K in keyof AdvancedState]: Partial<AdvancedState[K]> }>): AdvancedState {
  const out: AdvancedState = {
    Video: { ...base.Video }, Audio: { ...base.Audio }, Subs: { ...base.Subs },
    Network: { ...base.Network }, Files: { ...base.Files }, Segments: { ...base.Segments },
  };
  for (const tab of Object.keys(patch) as (keyof AdvancedState)[]) {
    Object.assign(out[tab], patch[tab]);
  }
  return out;
}

export function builtinPresets(): Preset[] {
  const base = defaultAdvancedState();
  return [
    {
      key: 'music', label: 'Music', icon: 'ph-vinyl-record', ruleKey: 'music',
      body: 'Best audio, converted to Opus, art and tags embedded, filed by artist and album.',
      extras: { cover: true, tags: true, chapters: false, lyrics: false, dupe: true, m3u: true, sponsor: false, sub: false },
      advanced: advOverride(base, { Audio: { extract: true, audioCodec: 'opus (source, 160k)' } }),
    },
    {
      key: 'video', label: 'Video 1080p', icon: 'ph-film-slate', ruleKey: 'video',
      body: 'Capped at 1080p, remuxed to MP4, chapters and English subs baked in.',
      extras: { cover: false, tags: false, chapters: false, lyrics: false, dupe: true, m3u: false, sponsor: false, sub: true },
      // keepVideo: false is explicit so -k's leftover per-stream files never land beside the output.
      advanced: advOverride(base, { Video: { resolution: '1080p', container: 'mp4 (remux)', chapters: true, keepVideo: false }, Audio: { extract: false } }),
    },
    {
      key: 'podcast', label: 'Podcast', icon: 'ph-microphone', ruleKey: 'podcast',
      body: 'M4A audio, chapters split into tracks, show notes written beside the file.',
      extras: { cover: false, tags: false, chapters: true, lyrics: false, dupe: true, m3u: false, sponsor: false, sub: false },
      advanced: advOverride(base, {
        Audio: { extract: true, audioCodec: 'm4a / aac (source, 128k)', splitChapters: true },
        Subs: { writeDescInfo: true },
      }),
    },
    {
      key: 'archive', label: 'Archive channel', icon: 'ph-archive', ruleKey: 'video',
      body: 'Everything at source quality, archive-aware so re-runs are cheap.',
      extras: { cover: false, tags: false, chapters: false, lyrics: false, dupe: true, m3u: false, sponsor: false, sub: false },
      advanced: advOverride(base, {
        Video: { resolution: 'Best available', container: 'Leave as downloaded', keepVideo: false },
        Audio: { extract: false },
      }),
    },
  ];
}

// App-level behaviours shown in Queue, not yt-dlp flags; file-handling toggles live in FILE_FLAG_DEFS.
export function builtinBehaviour(): BehaviourFlag[] {
  return [
    { key: 'notify', label: 'Notify me about the queue', on: true, flag: '(yt-dlp-gui)',
      desc: 'A job that fails notifies right away; otherwise one summary notification once every running/queued job has landed — never one per successful file.' },
    { key: 'sleepwake', label: 'Stop the machine sleeping mid-queue', on: true, flag: '(yt-dlp-gui)',
      desc: 'Holds off system idle-sleep while anything is running or queued, then releases it the moment the queue is empty.' },
  ];
}

export const PL_MODES: { key: PlaylistMode; label: string; note: string; flag: string }[] = [
  { key: 'all', label: 'Download the whole playlist', note: 'every item, in order', flag: '--yes-playlist' },
  { key: 'new', label: "Only what I don't have yet", note: 'skips ids already in your archive', flag: '--download-archive' },
  { key: 'range', label: 'Just these items', note: 'use the range field below', flag: '--playlist-items' },
  { key: 'watch', label: 'Queue it and keep watching it', note: 're-checked each time yt-dlp-gui starts, or on demand', flag: '--download-archive' },
];
