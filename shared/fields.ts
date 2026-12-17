// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

// Fields for the Advanced modal and Settings → Access & network. Each carries the real yt-dlp argv,
// so one table drives the UI, the command preview and the spawned process.
import type { AdvTab, AdvancedState, FieldDef, FieldState, ToggleFieldDef } from './types';

export const UA = {
  chromeMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  firefoxWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0',
  safariIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
};

/** The per-download proxy words that mean "no proxy, even if Settings has one". */
function isDirectProxy(value: string): boolean {
  return /^(direct|none)$/i.test(value.trim());
}

// ── Advanced (per-download) fields, grouped by tab ─────────────────────────

export const ADV_FIELDS: Record<AdvTab, FieldDef[]> = {
  // commandBuilder.ts joins these '-S' terms into one -S in field order, since yt-dlp puts each later
  // -S in front of earlier ones.
  Video: [
    {
      id: 'resolution', label: 'Resolution ceiling', type: 'select', default: '1080p',
      note: 'caps the picked format at {value}',
      options: [
        { label: 'Best available', args: [] },
        { label: '1080p', args: ['-S', 'res:1080'] },
        { label: '720p', args: ['-S', 'res:720'] },
        { label: '480p', args: ['-S', 'res:480'] },
        { label: '360p', args: ['-S', 'res:360'] },
        { label: 'Smallest file', args: ['-S', '+size'] },
      ],
    },
    {
      id: 'codec', label: 'Prefer codec', type: 'select', default: 'av01, then vp9',
      note: 'sorts formats to prefer {value}',
      options: [
        // vcodec:av01 already ranks the rest (vp9.2 > vp9 > h265 > h264); a second vcodec term is ignored.
        { label: 'av01, then vp9', args: ['-S', 'vcodec:av01'] },
        { label: 'vp9', args: ['-S', 'vcodec:vp9'] },
        { label: 'h264 (most compatible)', args: ['-S', 'vcodec:h264'] },
        { label: 'No preference', args: [] },
      ],
    },
    {
      id: 'container', label: 'Container', type: 'select', default: 'mp4 (remux)',
      note: 'repackages the result as {value}',
      options: [
        { label: 'Leave as downloaded', args: [] },
        { label: 'mp4 (remux)', args: ['--remux-video', 'mp4'] },
        { label: 'mkv (remux)', args: ['--remux-video', 'mkv'] },
        { label: 'mp4 (re-encode)', args: ['--recode-video', 'mp4'] },
      ],
    },
    {
      id: 'fps', label: 'Frame rate', type: 'select', default: 'Highest offered (60)',
      note: 'frame-rate preference: {value}',
      options: [
        { label: 'Highest offered (60)', args: [] },
        { label: 'Cap at 30', args: ['-S', 'fps:30'] },
        { label: 'No preference', args: [] },
      ],
    },
    {
      id: 'chapters', label: 'Embed chapters', type: 'toggle', default: true,
      args: ['--embed-chapters'], note: 'chapter markers written into the file',
    },
    {
      id: 'keepVideo', label: 'Keep the video as well as the audio', type: 'toggle', default: false,
      args: ['-k'], note: "the merged/converted file's source parts aren't deleted",
    },
  ],
  Audio: [
    { id: 'extract', label: 'Extract audio', type: 'toggle', default: false, args: ['-x'], note: 'pull the audio stream out and drop the video' },
    {
      id: 'audioCodec', label: 'Codec', type: 'select', default: 'opus (source, 160k)',
      note: 'convert with ffmpeg to {value}',
      options: [
        { label: 'Keep source', args: [] },
        { label: 'opus (source, 160k)', args: ['--audio-format', 'opus'] },
        { label: 'm4a / aac (source, 128k)', args: ['--audio-format', 'm4a'] },
        { label: 'mp3 (converted)', args: ['--audio-format', 'mp3'] },
        { label: 'flac (converted)', args: ['--audio-format', 'flac'] },
        { label: 'wav (converted)', args: ['--audio-format', 'wav'] },
      ],
    },
    {
      id: 'audioQuality', label: 'Quality', type: 'select', default: '0 — best',
      note: 'target bitrate: {value}',
      options: [
        { label: '0 — best', args: ['--audio-quality', '0'] },
        { label: '2 — good', args: ['--audio-quality', '2'] },
        { label: '5 — small', args: ['--audio-quality', '5'] },
        { label: '320 kbps', args: ['--audio-quality', '320K'] },
        { label: '192 kbps', args: ['--audio-quality', '192K'] },
        { label: '128 kbps', args: ['--audio-quality', '128K'] },
      ],
    },
    {
      // Scoped to ExtractAudio: stream-copying steps like EmbedThumbnail reject a filter.
      // commandBuilder.ts appends the encoder for the chosen codec.
      id: 'loudness', label: 'Loudness', type: 'select', default: 'Leave alone',
      note: 'loudness normalisation: {value} (re-encodes the audio)',
      options: [
        { label: 'Leave alone', args: [] },
        { label: 'Normalise to -14 LUFS', args: ['--postprocessor-args', 'ExtractAudio+ffmpeg_o:-af loudnorm=I=-14:TP=-1.5'] },
        { label: 'Normalise to -18 LUFS', args: ['--postprocessor-args', 'ExtractAudio+ffmpeg_o:-af loudnorm=I=-18:TP=-1.5'] },
      ],
    },
    // Cover art and subtitle download/embed are set only by the "Cover art" and "Subtitles" chips.
    { id: 'splitChapters', label: 'Split by chapter', type: 'toggle', default: false, args: ['--split-chapters'], note: 'one file per chapter' },
  ],
  // The subtitle fields only apply while the "Subtitles" or "Lyrics" chip is
  // on (writeDescInfo always does).
  Subs: [
    {
      id: 'subLangs', label: 'Languages offered', type: 'select', default: 'en, en-orig',
      note: 'languages: {value}',
      options: [
        { label: 'en', args: ['--sub-langs', 'en'] },
        { label: 'en, en-orig', args: ['--sub-langs', 'en,en-orig'] },
        { label: 'de', args: ['--sub-langs', 'de'] },
        { label: 'es', args: ['--sub-langs', 'es'] },
        { label: 'fr', args: ['--sub-langs', 'fr'] },
        { label: 'pt', args: ['--sub-langs', 'pt'] },
        { label: 'ja', args: ['--sub-langs', 'ja'] },
        { label: 'ko', args: ['--sub-langs', 'ko'] },
        { label: 'zh', args: ['--sub-langs', 'zh'] },
        { label: 'All available', args: ['--sub-langs', 'all'] },
        { label: 'None', args: [] },
      ],
    },
    { id: 'autoSubs', label: 'Auto-generated captions too', type: 'toggle', default: false, args: ['--write-auto-subs'], note: 'includes machine-generated captions' },
    {
      id: 'convertSubs', label: 'Convert to', type: 'select', default: 'srt',
      note: 'subtitle format: {value}',
      options: [
        { label: 'Leave as-is (vtt)', args: [] },
        { label: 'srt', args: ['--convert-subs', 'srt'] },
        { label: 'ass', args: ['--convert-subs', 'ass'] },
        { label: 'lrc (lyrics)', args: ['--convert-subs', 'lrc'] },
      ],
    },
    { id: 'writeDescInfo', label: 'Write description and info json', type: 'toggle', default: false, args: ['--write-description', '--write-info-json'], note: 'sidecar .description and .info.json files' },
  ],
  Network: [
    {
      id: 'cookies', label: 'Cookies', type: 'select', default: 'Use the default from Settings',
      note: 'cookies: {value}',
      options: [
        { label: 'Use the default from Settings', args: [], inherit: true },
        { label: 'None', args: [] },
        { label: 'From Chrome', args: ['--cookies-from-browser', 'chrome'] },
        { label: 'From Firefox', args: ['--cookies-from-browser', 'firefox'] },
        { label: 'From Safari', args: ['--cookies-from-browser', 'safari'] },
        { label: 'From Brave', args: ['--cookies-from-browser', 'brave'] },
      ],
    },
    {
      id: 'rate', label: 'Rate limit', type: 'select', default: 'Use the default from Settings',
      note: 'download speed capped at {value}',
      options: [
        { label: 'Use the default from Settings', args: [], inherit: true },
        // No flag at all: yt-dlp rejects -r 0 ("rate limit must be positive").
        { label: 'Unlimited', args: [] },
        { label: '8M', args: ['-r', '8M'] },
        { label: '4M', args: ['-r', '4M'] },
        { label: '1M', args: ['-r', '1M'] },
        { label: '500K', args: ['-r', '500K'] },
      ],
    },
    {
      id: 'frag', label: 'Concurrent fragments', type: 'select', default: 'Use the default from Settings',
      note: '{value} fragments in parallel',
      options: [
        { label: 'Use the default from Settings', args: [], inherit: true },
        { label: '1', args: ['-N', '1'] },
        { label: '4', args: ['-N', '4'] },
        { label: '8', args: ['-N', '8'] },
        { label: '16', args: ['-N', '16'] },
      ],
    },
    {
      id: 'sleep', label: 'Spacing between requests', type: 'select', default: 'Use the default from Settings',
      note: 'waits {value} between requests',
      options: [
        { label: 'Use the default from Settings', args: [], inherit: true },
        { label: 'None', args: [] },
        { label: '1.5s', args: ['--sleep-requests', '1.5'] },
        // --sleep-requests only takes one number; there's no random range for it.
        { label: '5s', args: ['--sleep-requests', '5'] },
        { label: '10s', args: ['--sleep-requests', '10'] },
      ],
    },
    {
      id: 'retries', label: 'Retries', type: 'select', default: 'Use the default from Settings',
      note: 'retries {value} times',
      options: [
        { label: 'Use the default from Settings', args: [], inherit: true },
        { label: '3', args: ['--retries', '3', '--fragment-retries', '3'] },
        { label: '10', args: ['--retries', '10', '--fragment-retries', '10'] },
        { label: 'Infinite', args: ['--retries', 'infinite', '--fragment-retries', 'infinite'] },
      ],
    },
    {
      id: 'agent', label: 'User agent', type: 'select', default: 'Use the default from Settings',
      note: 'user agent: {value}',
      options: [
        { label: 'Use the default from Settings', args: [], inherit: true },
        { label: 'Default (yt-dlp)', args: [] },
        { label: 'Chrome on macOS', args: ['--user-agent', UA.chromeMac] },
        { label: 'Firefox on Windows', args: ['--user-agent', UA.firefoxWin] },
        { label: 'Safari on iOS', args: ['--user-agent', UA.safariIos] },
      ],
    },
    {
      id: 'geo', label: 'Geo bypass', type: 'select', default: 'Use the default from Settings',
      note: 'geo-restriction handling: {value}',
      options: [
        { label: 'Use the default from Settings', args: [], inherit: true },
        { label: 'Off', args: [] },
        { label: 'Auto (proxy country)', args: ['--geo-bypass'] },
        { label: 'US', args: ['--geo-bypass-country', 'US'] },
        { label: 'GB', args: ['--geo-bypass-country', 'GB'] },
        { label: 'DE', args: ['--geo-bypass-country', 'DE'] },
        { label: 'JP', args: ['--geo-bypass-country', 'JP'] },
      ],
    },
    {
      // Blank uses the Settings proxy; "direct"/"none" sends --proxy "", which yt-dlp reads as no proxy.
      id: 'proxy', label: 'Proxy for this download', type: 'text', default: '',
      placeholder: 'Settings proxy · "direct" = none', note: 'proxy for this download: {value}',
      argsFor: (v) => {
        const t = v.trim();
        if (!t) return [];
        return isDirectProxy(t) ? ['--proxy', ''] : ['--proxy', t];
      },
    },
  ],
  Files: [
    {
      id: 'template', label: 'Output template', type: 'select', default: "This download's library rule",
      note: 'files land using {value}',
      options: [
        { label: "This download's library rule", args: [] },
        { label: 'Ask me where to save', args: [] },
      ],
    },
    {
      id: 'trim', label: 'Trim long filenames at', type: 'select', default: '120 characters',
      note: 'filenames capped at {value}',
      options: [
        { label: '80 characters', args: ['--trim-filenames', '80'] },
        { label: '120 characters', args: ['--trim-filenames', '120'] },
        { label: '200 characters', args: ['--trim-filenames', '200'] },
        { label: 'No limit', args: [] },
      ],
    },
  ],
  // Which part of the source is kept: a time range clip and SponsorBlock removal.
  Segments: [
    // No argv of their own: commandBuilder.ts combines both into one --download-sections range.
    {
      id: 'clipStart', label: 'Clip start', type: 'text', default: '',
      placeholder: '0:00 (leave blank for the start)', note: 'starts at {value}',
      argsFor: () => [],
    },
    {
      id: 'clipEnd', label: 'Clip end', type: 'text', default: '',
      placeholder: '1:23:45 (leave blank for the end)', note: 'ends at {value}',
      argsFor: () => [],
    },
    {
      id: 'sponsorblock', label: 'Remove SponsorBlock segments', type: 'select', default: 'Off',
      note: 'strips {value} (community-submitted, sponsor.ajay.app)',
      options: [
        { label: 'Off', args: [] },
        { label: 'Sponsor segments', args: ['--sponsorblock-remove', 'sponsor'] },
        { label: 'Sponsor + self-promo', args: ['--sponsorblock-remove', 'sponsor,selfpromo'] },
        { label: 'Sponsor + intro/outro', args: ['--sponsorblock-remove', 'sponsor,intro,outro'] },
        { label: 'All common categories', args: ['--sponsorblock-remove', 'sponsor,selfpromo,interaction,intro,outro,preview,music_offtopic'] },
      ],
    },
  ],
};

/** Global file-handling toggles, edited on the Library rules screen and mirrored in Advanced → Files. */
export const FILE_FLAG_DEFS: ToggleFieldDef[] = [
  { id: 'archive', label: 'Remember what I already have', type: 'toggle', default: true, args: ['--download-archive'], note: 'ids already downloaded are skipped' },
  { id: 'restrict', label: 'Plain ASCII filenames', type: 'toggle', default: false, args: ['--restrict-filenames'], note: 'ASCII-only names, safe on any filesystem' },
  { id: 'nooverwrite', label: 'Never overwrite a file', type: 'toggle', default: true, args: ['--no-overwrites', '--no-post-overwrites'], note: 'existing files are never clobbered, converted ones included' },
  { id: 'continueDl', label: 'Resume interrupted downloads', type: 'toggle', default: true, args: ['-c'], note: 'a partial file picks up where it stopped' },
  { id: 'partfolder', label: 'Hide files until they are finished', type: 'toggle', default: true, args: ['--part', '--no-mtime'], note: 'half-written files keep a .part name until they finish' },
];

// ── Settings → Access & network (global defaults) ──────────────────────────

export const ACCESS_FIELDS: FieldDef[] = [
  {
    id: 'rate', label: 'Default rate limit', type: 'select', default: '4M',
    note: 'download speed capped at {value}',
    options: [
      { label: 'Unlimited', args: [] },
      { label: '8M', args: ['-r', '8M'] },
      { label: '4M', args: ['-r', '4M'] },
      { label: '1M', args: ['-r', '1M'] },
      { label: '500K', args: ['-r', '500K'] },
    ],
  },
  {
    id: 'sleep', label: 'Spacing between requests', type: 'select', default: '1.5s',
    note: 'waits {value} between requests',
    options: [
      { label: 'None', args: [] },
      { label: '1.5s', args: ['--sleep-requests', '1.5'] },
      { label: '5s', args: ['--sleep-requests', '5'] },
      { label: '10s', args: ['--sleep-requests', '10'] },
    ],
  },
  {
    id: 'throttle', label: 'Restart if throttled below', type: 'select', default: '100K',
    note: 'restarts a stalled download under {value}',
    options: [
      { label: 'Off', args: [] },
      { label: '100K', args: ['--throttled-rate', '100K'] },
      { label: '500K', args: ['--throttled-rate', '500K'] },
    ],
  },
  {
    id: 'frag', label: 'Concurrent fragments', type: 'select', default: '4',
    note: '{value} fragments in parallel',
    options: [
      { label: '1', args: ['-N', '1'] },
      { label: '4', args: ['-N', '4'] },
      { label: '8', args: ['-N', '8'] },
      { label: '16', args: ['-N', '16'] },
    ],
  },
  {
    id: 'retries', label: 'Retry count', type: 'select', default: '10',
    note: 'retries {value} times',
    options: [
      { label: '3', args: ['--retries', '3', '--fragment-retries', '3'] },
      { label: '10', args: ['--retries', '10', '--fragment-retries', '10'] },
      { label: 'Infinite', args: ['--retries', 'infinite', '--fragment-retries', 'infinite'] },
    ],
  },
  {
    id: 'agent', label: 'User agent', type: 'select', default: 'Default (yt-dlp)',
    note: 'user agent: {value}',
    options: [
      { label: 'Default (yt-dlp)', args: [] },
      { label: 'Chrome on macOS', args: ['--user-agent', UA.chromeMac] },
      { label: 'Firefox on Windows', args: ['--user-agent', UA.firefoxWin] },
      { label: 'Safari on iOS', args: ['--user-agent', UA.safariIos] },
    ],
  },
  {
    id: 'cookies', label: 'Cookies', type: 'select', default: 'None',
    note: 'cookies: {value}',
    options: [
      { label: 'None', args: [] },
      { label: 'From Chrome', args: ['--cookies-from-browser', 'chrome'] },
      { label: 'From Firefox', args: ['--cookies-from-browser', 'firefox'] },
      { label: 'From Safari', args: ['--cookies-from-browser', 'safari'] },
      { label: 'From Brave', args: ['--cookies-from-browser', 'brave'] },
    ],
  },
  {
    id: 'auth', label: 'Authentication', type: 'select', default: 'None',
    note: 'authentication: {value}',
    options: [
      { label: 'None', args: [] },
      { label: '.netrc file', args: ['--netrc'] },
    ],
  },
  {
    id: 'geo', label: 'Geo restriction', type: 'select', default: 'Off',
    note: 'geo-restriction handling: {value}',
    options: [
      { label: 'Off', args: [] },
      { label: 'Auto (proxy country)', args: ['--geo-bypass'] },
      { label: 'US', args: ['--geo-bypass-country', 'US'] },
      { label: 'GB', args: ['--geo-bypass-country', 'GB'] },
      { label: 'DE', args: ['--geo-bypass-country', 'DE'] },
      { label: 'JP', args: ['--geo-bypass-country', 'JP'] },
    ],
  },
  {
    id: 'proxy', label: 'Proxy', type: 'text', default: '',
    placeholder: 'socks5://127.0.0.1:9050', note: 'routed through {value}',
    argsFor: (v) => (v.trim() ? ['--proxy', v.trim()] : []),
  },
  {
    id: 'ipv', label: 'IP protocol', type: 'select', default: 'Automatic',
    note: 'IP protocol: {value}',
    options: [
      { label: 'Automatic', args: [] },
      { label: 'Force IPv4', args: ['-4'] },
      { label: 'Force IPv6', args: ['-6'] },
    ],
  },
  {
    id: 'client', label: 'Player client', type: 'select', default: 'Automatic',
    note: 'player client: {value}',
    options: [
      { label: 'Automatic', args: [] },
      { label: 'web_safari', args: ['--extractor-args', 'youtube:player_client=web_safari'] },
      { label: 'ios', args: ['--extractor-args', 'youtube:player_client=ios'] },
      { label: 'android', args: ['--extractor-args', 'youtube:player_client=android'] },
      { label: 'tv', args: ['--extractor-args', 'youtube:player_client=tv'] },
    ],
  },
];

export function defaultFieldState(defs: FieldDef[]): FieldState {
  const out: FieldState = {};
  for (const f of defs) out[f.id] = f.default;
  return out;
}

export function defaultAdvancedState(): AdvancedState {
  return {
    Video: defaultFieldState(ADV_FIELDS.Video),
    Audio: defaultFieldState(ADV_FIELDS.Audio),
    Subs: defaultFieldState(ADV_FIELDS.Subs),
    Network: defaultFieldState(ADV_FIELDS.Network),
    Files: defaultFieldState(ADV_FIELDS.Files),
    Segments: defaultFieldState(ADV_FIELDS.Segments),
  };
}
