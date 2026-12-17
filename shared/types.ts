// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

// Shared by the Electron main process and the renderer, so no DOM or Node APIs here.

export type FieldValue = string | boolean;

export interface SelectOption {
  label: string;
  /** argv tokens this choice contributes; empty = no-op / uses yt-dlp's own default. */
  args: string[];
  /** On a per-download field mirroring a Settings field: use the Settings value, not "explicitly off". */
  inherit?: boolean;
}

export interface SelectFieldDef {
  id: string;
  label: string;
  type: 'select';
  options: SelectOption[];
  default: string;
  /** Plain-English note shown in the command drawer, {value} is replaced with the option label. */
  note: string;
}

export interface ToggleFieldDef {
  id: string;
  label: string;
  type: 'toggle';
  args: string[];
  default: boolean;
  note: string;
}

export interface TextFieldDef {
  id: string;
  label: string;
  type: 'text';
  placeholder: string;
  default: string;
  note: string;
  /** Build argv tokens from the raw text, or [] if the value is blank. */
  argsFor: (value: string) => string[];
}

export type FieldDef = SelectFieldDef | ToggleFieldDef | TextFieldDef;

export type FieldState = Record<string, FieldValue>;

export const ADV_TABS = ['Video', 'Audio', 'Subs', 'Network', 'Files', 'Segments'] as const;
export type AdvTab = (typeof ADV_TABS)[number];

export type AdvancedState = Record<AdvTab, FieldState>;

export interface LibraryRule {
  key: string;
  label: string;
  icon: string;
  /** Path segments: one containing `%(` is a yt-dlp output-template field, anything else a literal folder. */
  tokens: string[];
  removable: boolean;
}

export interface Preset {
  key: string;
  label: string;
  icon: string;
  body: string;
  ruleKey: string;
  extras: Record<string, boolean>;
  advanced: AdvancedState;
}

export interface FileFlagsState {
  archive: boolean;
  restrict: boolean;
  nooverwrite: boolean;
  continueDl: boolean;
  /** A file-handling choice like the others here, not an app preference in the behaviour flags. */
  partfolder: boolean;
}

export type PlaylistMode = 'all' | 'new' | 'range' | 'watch';

export interface PlaylistOptions {
  mode: PlaylistMode;
  range: string;
  order: 'Playlist order' | 'Reverse (oldest first)' | 'Random';
  folder: 'Use library rule' | 'One folder named after the playlist' | 'Flat — no extra folder';
}

/** Everything needed to build a real yt-dlp invocation for one job. */
export interface DownloadSpec {
  url: string;
  isPlaylist: boolean;
  presetKey: string;
  ruleKey: string;
  tokens: string[];
  extras: Record<string, boolean>;
  advanced: AdvancedState;
  fileFlags: FileFlagsState;
  libraryRoot: string;
  playlist?: PlaylistOptions;
  /** The video id when known up front (a probed single video), so archive lookups needn't re-resolve it. */
  videoId?: string;
}

export interface CommandSegment {
  text: string;
  kind: 'bin' | 'flag' | 'url';
  note?: string;
}

export interface BuiltCommand {
  argv: string[];
  segments: CommandSegment[];
  notes: { flag: string; note: string }[];
}

export type QueueStatus = 'run' | 'wait' | 'done' | 'err' | 'paused';

export interface QueueJob {
  id: string;
  url: string;
  title: string;
  icon: string;
  status: QueueStatus;
  pct: number;
  speedMBs: number;
  etaSeconds: number;
  dest: string;
  stage: string;
  fragments: string;
  presetLabel: string;
  error?: string;
  errorIsCookies?: boolean;
  createdAt: number;
  videoId?: string;
  /** Raw stdout/stderr lines yt-dlp printed for this job, capped to the last few hundred. */
  rawLog: string[];
  /** One entry per video yt-dlp wrote to archive.txt in this job, so each item of a playlist or batch
   *  gets its own ArchiveMeta. */
  archivedItems: { videoId: string; title: string; dest: string }[];
}

export interface HistoryEntry {
  id: string;
  when: number;
  title: string;
  kind: string;
  dest: string;
  size: string;
  sourceUrl: string;
  /** The video id if known at download time, so "remove from archive" can target its line directly. */
  videoId?: string;
  /** The preset and rule the download ran with, so "Download again" repeats it; may be absent. */
  presetKey?: string;
  ruleKey?: string;
}

/** One raw line from archive.txt, independent of yt-dlp-gui's own history log. */
export interface ArchiveEntry {
  extractor: string;
  id: string;
}

/** yt-dlp-gui's record of an archived video, kept beside yt-dlp's own archive.txt lines.
 *  Clearing history leaves it, so the Archive tab can still show a title and destination. */
export interface ArchiveMeta {
  videoId: string;
  title: string;
  kind: string;
  dest: string;
  sourceUrl: string;
  addedAt: number;
}

export type EngineChannel = string;

/** Release channel per engine. Saved by main outside AppSettings, so the renderer's saveAll can't
 *  overwrite it with a stale copy. */
export interface EngineChannels {
  ytdlp: EngineChannel;
  ffmpeg: EngineChannel;
  app: EngineChannel;
}

export interface EngineInfo {
  key: 'ytdlp' | 'ffmpeg' | 'app';
  name: string;
  role: string;
  icon: string;
  version: string;
  latest: string;
  path: string;
  channel: EngineChannel;
  channels: EngineChannel[];
  state: 'current' | 'outdated' | 'updating' | 'unknown' | 'missing';
}

export interface BehaviourFlag {
  key: string;
  label: string;
  desc: string;
  flag: string;
  on: boolean;
}

export interface AccessState extends Record<string, FieldValue> {}

export interface AppSettings {
  /** Main expands a leading "~" on save and load, since its fs calls don't. */
  libraryRoot: string;
  access: AccessState;
  behaviour: BehaviourFlag[];
  // No interval options: there is no background scheduler, so this is only read at launch.
  autoUpdate: 'On launch' | "Never — I'll do it";
  updatePolicy: 'Ask me first' | 'Install quietly' | 'Install only yt-dlp';
  fileFlags: FileFlagsState;
  activePreset: string;
  /** How many jobs QueueManager.pump() runs at once. */
  parallelSlots: number;
}

export interface AppData {
  settings: AppSettings;
  rules: LibraryRule[];
  presets: Preset[];
  history: HistoryEntry[];
  /** Keyed by video id — see ArchiveMeta. */
  archiveMeta: Record<string, ArchiveMeta>;
  watchedPlaylists: WatchedPlaylist[];
  /** The saved queue, restored on launch so quitting or a crash doesn't lose pending jobs. */
  queue: PersistedQueueJob[];
  engineChannels: EngineChannels;
}

/** A queue job plus the spec needed to restart it. Saved `run` jobs become `wait` (no process survives
 *  an exit), and `done` jobs aren't saved, as History already has them. */
export interface PersistedQueueJob {
  job: QueueJob;
  spec: DownloadSpec;
}

/** A "watch" playlist, re-queued at launch (at most hourly) or via "Check now"; the archive skips old items.
 *  Skipped while its URL is still queued: two runs would fight over .part files and archive.txt. */
export interface WatchedPlaylist {
  id: string;
  url: string;
  title: string;
  icon: string;
  presetLabel: string;
  dest: string;
  spec: DownloadSpec;
  addedAt: number;
  lastCheckedAt: number | null;
}

/** Metadata resolved for a pasted URL — either a single item or a playlist. */
export interface ResolvedSingle {
  kind: 'single';
  url: string;
  title: string;
  uploader: string;
  site: string;
  date: string;
  views: string;
  duration: string;
  notes: string[];
  alreadyInArchive: boolean;
  videoId?: string;
  formats: { label: string; code: string; size: string }[];
}

export interface ResolvedPlaylist {
  kind: 'playlist';
  url: string;
  title: string;
  uploader: string;
  site: string;
  count: number;
  totalLabel: string;
  totalDurationSec: number;
  newCount: number;
}

export type ResolvedMeta = ResolvedSingle | ResolvedPlaylist;
