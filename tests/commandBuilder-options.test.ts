// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import {
  buildDownloadCommand, commandLine, destFolder, outputTemplate, playlistItems, resolveOutputTokens, safeToken, shellQuote,
} from '@shared/commandBuilder';
import { ACCESS_FIELDS, ADV_FIELDS, defaultAdvancedState, defaultFieldState } from '@shared/fields';
import { builtinPresets, builtinRules } from '@shared/defaults';
import type { AccessState, AdvancedState, DownloadSpec, PlaylistOptions } from '@shared/types';

const access = defaultFieldState(ACCESS_FIELDS);
const rules = builtinRules();
const presets = builtinPresets();
const ROOT = '/home/user/yt-dlp-gui';

function specFor(presetKey: string, overrides: Partial<DownloadSpec> = {}): DownloadSpec {
  const preset = presets.find((p) => p.key === presetKey)!;
  const rule = rules.find((r) => r.key === preset.ruleKey)!;
  return {
    url: 'https://www.youtube.com/watch?v=abc123',
    isPlaylist: false,
    presetKey: preset.key,
    ruleKey: rule.key,
    tokens: rule.tokens,
    extras: preset.extras,
    advanced: preset.advanced,
    fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: false },
    libraryRoot: ROOT,
    ...overrides,
  };
}

function advancedFor(presetKey: string, patch: (a: AdvancedState) => void): AdvancedState {
  const a = JSON.parse(JSON.stringify(presets.find((p) => p.key === presetKey)!.advanced)) as AdvancedState;
  patch(a);
  return a;
}

function playlist(overrides: Partial<PlaylistOptions>): PlaylistOptions {
  return { mode: 'all', range: '', order: 'Playlist order', folder: 'Use library rule', ...overrides };
}

const count = (argv: string[], token: string) => argv.filter((a) => a === token).length;
const valueOf = (argv: string[], flag: string) => argv[argv.indexOf(flag) + 1];

describe('"Only what I don\'t have yet" playlist mode', () => {
  it('never sends --break-on-existing, in any order — the archive alone skips what you have and carries on', () => {
    for (const order of ['Playlist order', 'Reverse (oldest first)', 'Random'] as const) {
      const argv = buildDownloadCommand(specFor('video', { isPlaylist: true, playlist: playlist({ mode: 'new', order }) }), access).argv;
      expect(argv).not.toContain('--break-on-existing');
      expect(argv).toContain('--download-archive');
    }
  });
});

describe('values yt-dlp rejects at option parsing', () => {
  it('"Unlimited" sends no rate flag at all (yt-dlp refuses -r 0), in Settings and per download', () => {
    const fromSettings = buildDownloadCommand(specFor('music'), { ...access, rate: 'Unlimited' }).argv;
    expect(fromSettings).not.toContain('-r');
    const perDownload = buildDownloadCommand(
      specFor('music', { advanced: advancedFor('music', (a) => { a.Network.rate = 'Unlimited'; }) }),
      { ...access, rate: '4M' },
    ).argv;
    expect(perDownload).not.toContain('-r');
  });

  it('no option anywhere maps to -r 0 or a non-numeric --sleep-requests', () => {
    const allOptions = [...ACCESS_FIELDS, ...Object.values(ADV_FIELDS).flat()].flatMap((f) => (f.type === 'select' ? f.options : []));
    for (const o of allOptions) {
      const r = o.args.indexOf('-r');
      if (r >= 0) expect(o.args[r + 1]).not.toBe('0');
      const s = o.args.indexOf('--sleep-requests');
      if (s >= 0) expect(Number(o.args[s + 1])).toBeGreaterThan(0);
    }
  });

  it('a playlist range typed with spaces (as the placeholder shows) is sent without them', () => {
    const argv = buildDownloadCommand(specFor('video', { isPlaylist: true, playlist: playlist({ mode: 'range', range: ' 1-20, 25, 30- ' }) }), access).argv;
    expect(valueOf(argv, '--playlist-items')).toBe('1-20,25,30-');
    expect(playlistItems({ range: '   ' })).toBe('1-20');
  });

  it('a stray, doubled or trailing comma in the range is dropped (yt-dlp rejects empty entries)', () => {
    expect(playlistItems({ range: '1-20, 25,' })).toBe('1-20,25');
    expect(playlistItems({ range: '1-3,,5' })).toBe('1-3,5');
    expect(playlistItems({ range: ', ,' })).toBe('1-20');
  });

  it('a stored choice that is not offered ("3–6s random") inherits the Settings value per download', () => {
    const stale = advancedFor('music', (a) => { a.Network.sleep = '3–6s random'; a.Network.rate = 'gone'; });
    const built = buildDownloadCommand(specFor('music', { advanced: stale }), { ...access, sleep: '10s', rate: '1M' });
    expect(valueOf(built.argv, '--sleep-requests')).toBe('10');
    expect(valueOf(built.argv, '-r')).toBe('1M');
    expect(count(built.argv, '--sleep-requests')).toBe(1);
  });

  it('a stale Settings value falls back to the Settings field default', () => {
    const argv = buildDownloadCommand(specFor('music'), { ...access, sleep: '3–6s random' }).argv;
    expect(valueOf(argv, '--sleep-requests')).toBe('1.5');
  });
});

describe('loudness normalisation', () => {
  it('is scoped to ExtractAudio with an explicit encoder, so a stream copy (opus → opus) can still be filtered', () => {
    const argv = buildDownloadCommand(
      specFor('music', { advanced: advancedFor('music', (a) => { a.Audio.loudness = 'Normalise to -14 LUFS'; }) }),
      access,
    ).argv;
    expect(valueOf(argv, '--postprocessor-args')).toBe('ExtractAudio+ffmpeg_o:-af loudnorm=I=-14:TP=-1.5 -c:a libopus -b:a 160k');
  });

  it('follows the chosen codec and an explicit bitrate', () => {
    const argv = buildDownloadCommand(
      specFor('music', { advanced: advancedFor('music', (a) => { a.Audio.loudness = 'Normalise to -18 LUFS'; a.Audio.audioCodec = 'mp3 (converted)'; a.Audio.audioQuality = '192 kbps'; }) }),
      access,
    ).argv;
    expect(valueOf(argv, '--postprocessor-args')).toBe('ExtractAudio+ffmpeg_o:-af loudnorm=I=-18:TP=-1.5 -c:a libmp3lame -b:a 192k');
  });

  it('is skipped for "Keep source", where there is no known codec to re-encode to', () => {
    const argv = buildDownloadCommand(
      specFor('music', { advanced: advancedFor('music', (a) => { a.Audio.loudness = 'Normalise to -14 LUFS'; a.Audio.audioCodec = 'Keep source'; }) }),
      access,
    ).argv;
    expect(argv).not.toContain('--postprocessor-args');
  });

  it('never uses the bare ffmpeg: key that leaked into the stream-copying postprocessors', () => {
    const loud = ADV_FIELDS.Audio.find((f) => f.id === 'loudness')!;
    if (loud.type !== 'select') throw new Error('loudness is a select');
    for (const o of loud.options) expect(o.args.join(' ')).not.toMatch(/(^| )ffmpeg:/);
  });
});

describe('--split-chapters', () => {
  it('gets a chapter: template in the same library folder, not yt-dlp\'s working directory', () => {
    const spec = specFor('podcast');
    const argv = buildDownloadCommand(spec, access).argv;
    expect(argv).toContain('--split-chapters');
    const chapter = argv.find((a) => a.startsWith('chapter:'))!;
    expect(argv[argv.indexOf(chapter) - 1]).toBe('-o');
    const root = spec.libraryRoot.replace(/\/+$/, '');
    expect(argv[argv.indexOf('-P') + 1]).toBe(root);
    expect(root + '/' + chapter.slice('chapter:'.length)).toBe(`${destFolder(spec)}%(upload_date)s - %(title)s [%(id)s] - %(section_number)03d %(section_title)s.%(ext)s`);
  });

  it('adds no chapter template when nothing splits', () => {
    expect(buildDownloadCommand(specFor('video'), access).argv.some((a) => a.startsWith('chapter:'))).toBe(false);
  });
});

describe('copied command line', () => {
  const awkward = specFor('music', {
    url: 'https://www.youtube.com/watch?v=abc123&list=PLx',
    libraryRoot: "/home/user/My Music's (lib); $HOME | `x` > y * ?",
  });

  it('single-quotes anything with shell metacharacters and leaves plain arguments bare', () => {
    expect(shellQuote('--embed-metadata')).toBe('--embed-metadata');
    expect(shellQuote('res:1080,vcodec:av01')).toBe('res:1080,vcodec:av01');
    expect(shellQuote('a&b')).toBe("'a&b'");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    expect(shellQuote('')).toBe("''");
    expect(shellQuote('~/x')).toBe("'~/x'");
  });

  it('keeps the on-screen segments readable (no shell quoting of the URL)', () => {
    const built = buildDownloadCommand(awkward, access);
    expect(built.segments.at(-1)!.text).toBe('https://www.youtube.com/watch?v=abc123&list=PLx');
  });

  it.skipIf(process.platform === 'win32')('round-trips through a POSIX shell to exactly the spawned argv, for every built-in preset', () => {
    for (const p of presets) {
      const built = buildDownloadCommand({ ...specFor(p.key), url: awkward.url, libraryRoot: awkward.libraryRoot }, { ...access, agent: 'Chrome on macOS' });
      const line = commandLine(built);
      // `yt-dlp` is swapped for printf, which prints each argument NUL-terminated.
      const out = execFileSync('sh', ['-c', `printf '%s\\0' ${line.replace(/^yt-dlp /, '')}`], { encoding: 'utf8' });
      expect(out.split('\0').slice(0, -1)).toEqual(built.argv);
    }
  });
});

describe('Cover art and Subtitles chips are the only switch for their flags', () => {
  const subFlags = ['--write-subs', '--embed-subs', '--sub-langs', '--convert-subs', '--write-auto-subs'];
  const chipOwned = ['coverArt', 'writeSubs', 'embedSubs'];

  it('the Advanced tabs have no toggle of their own for these flags (it would be a control that does nothing)', () => {
    const ids = Object.values(ADV_FIELDS).flat().map((f) => f.id);
    for (const id of chipOwned) expect(ids).not.toContain(id);
    const advArgs = Object.values(ADV_FIELDS).flat().flatMap((f) => (f.type === 'toggle' ? f.args : f.type === 'select' ? f.options.flatMap((o) => o.args) : []));
    for (const flag of ['--embed-thumbnail', '--write-subs', '--embed-subs']) expect(advArgs).not.toContain(flag);
    for (const p of presets) for (const id of chipOwned) expect(p.advanced.Audio[id] ?? p.advanced.Subs[id]).toBeUndefined();
  });

  it('chip off: no subtitle flags at all, even with a saved preset\'s old subtitle keys on', () => {
    const preset = presets.find((p) => p.key === 'video')!;
    const advanced = advancedFor('video', (a) => { a.Subs.writeSubs = true; a.Subs.embedSubs = true; a.Subs.autoSubs = true; });
    const argv = buildDownloadCommand(specFor('video', { extras: { ...preset.extras, sub: false }, advanced }), access).argv;
    for (const f of subFlags) expect(argv).not.toContain(f);
  });

  it('chip off: no --embed-thumbnail, even with a saved preset\'s old coverArt key on', () => {
    for (const key of ['video', 'podcast', 'archive']) {
      const advanced = advancedFor(key, (a) => { a.Audio.coverArt = true; });
      expect(buildDownloadCommand(specFor(key, { advanced }), access).argv).not.toContain('--embed-thumbnail');
    }
  });

  it('the Music preset (Subtitles chip off) fetches no subtitles', () => {
    expect(buildDownloadCommand(specFor('music'), access).argv).not.toContain('--write-subs');
  });

  it('chip on: each flag exactly once, even with a saved preset\'s old keys off', () => {
    const preset = presets.find((p) => p.key === 'video')!;
    const advanced = advancedFor('video', (a) => { a.Audio.coverArt = false; a.Subs.writeSubs = false; a.Subs.embedSubs = false; });
    const argv = buildDownloadCommand(specFor('video', { extras: { ...preset.extras, cover: true, sub: true }, advanced }), access).argv;
    expect(count(argv, '--embed-thumbnail')).toBe(1);
    expect(count(argv, '--write-subs')).toBe(1);
    expect(count(argv, '--embed-subs')).toBe(1);
    expect(valueOf(argv, '--sub-langs')).toBe('en,en-orig');
  });

  it('Subtitles + Lyrics: --write-subs once, and only the lrc conversion', () => {
    const preset = presets.find((p) => p.key === 'video')!;
    const argv = buildDownloadCommand(specFor('video', { extras: { ...preset.extras, sub: true, lyrics: true } }), access).argv;
    expect(count(argv, '--write-subs')).toBe(1);
    expect(count(argv, '--convert-subs')).toBe(1);
    expect(valueOf(argv, '--convert-subs')).toBe('lrc');
  });
});

describe('format sorting', () => {
  it('sends one -S in field order, so the resolution ceiling outranks a frame-rate cap', () => {
    const advanced = advancedFor('video', (a) => { a.Video.fps = 'Cap at 30'; });
    const argv = buildDownloadCommand(specFor('video', { advanced }), access).argv;
    expect(count(argv, '-S')).toBe(1);
    expect(valueOf(argv, '-S')).toBe('res:1080,vcodec:av01,fps:30');
  });
});

describe('Settings → Access values all reach argv', () => {
  it('the Settings proxy is used when the per-download proxy is blank, and a per-download proxy wins', () => {
    const withSettings = { ...access, proxy: 'socks5://127.0.0.1:9050' };
    expect(valueOf(buildDownloadCommand(specFor('music'), withSettings).argv, '--proxy')).toBe('socks5://127.0.0.1:9050');
    const own = advancedFor('music', (a) => { a.Network.proxy = 'http://10.0.0.1:3128'; });
    const argv = buildDownloadCommand(specFor('music', { advanced: own }), withSettings).argv;
    expect(count(argv, '--proxy')).toBe(1);
    expect(valueOf(argv, '--proxy')).toBe('http://10.0.0.1:3128');
  });

  it('a per-download proxy of "direct" (or "none") turns a Settings proxy off with --proxy ""', () => {
    const withSettings = { ...access, proxy: 'socks5://127.0.0.1:9050' };
    for (const word of ['direct', ' Direct ', 'none']) {
      const built = buildDownloadCommand(specFor('music', { advanced: advancedFor('music', (a) => { a.Network.proxy = word; }) }), withSettings);
      expect(count(built.argv, '--proxy')).toBe(1);
      expect(built.argv[built.argv.indexOf('--proxy') + 1]).toBe('');
      expect(built.segments.some((s) => s.text === '--proxy ""')).toBe(true);
      expect(commandLine(built)).toContain("--proxy ''");
    }
  });

  it('emits every Access-only field and lets a per-download "None" override Settings', () => {
    const argv = buildDownloadCommand(
      specFor('music', { advanced: advancedFor('music', (a) => { a.Network.cookies = 'None'; }) }),
      { ...access, ipv: 'Force IPv4', auth: '.netrc file', client: 'tv', cookies: 'From Firefox' },
    ).argv;
    expect(argv).toContain('-4');
    expect(argv).toContain('--netrc');
    expect(argv).toEqual(expect.arrayContaining(['--extractor-args', 'youtube:player_client=tv']));
    expect(argv).not.toContain('--cookies-from-browser');
  });
});

describe('output path', () => {
  it('a rule with no tokens, or ending in a plain folder name, still gets a per-video filename inside the library', () => {
    expect(outputTemplate(ROOT, [])).toBe(`${ROOT}/%(title)s [%(id)s].%(ext)s`);
    expect(outputTemplate(ROOT, ['Music'])).toBe(`${ROOT}/Music/%(title)s [%(id)s].%(ext)s`);
    expect(destFolder(specFor('music', { tokens: ['Music'] }))).toBe(`${ROOT}/Music/`);
  });

  it('a folder name can never lead outside the library folder: "..", absolute paths, drive letters and "~" are dropped', () => {
    expect(safeToken('../../Pictures')).toBe('Pictures');
    expect(safeToken('/home/me/Pictures')).toBe('home/me/Pictures');
    expect(safeToken('C:\\Users\\me')).toBe('Users/me');
    expect(safeToken('~/Music')).toBe('Music');
    expect(safeToken('a/./b/../c')).toBe('a/b/c');
    expect(safeToken('Documentaries / %(uploader)s')).toBe('Documentaries/%(uploader)s');
    expect(safeToken('%(upload_date>%Y/%m)s')).toBe('%(upload_date>%Y/%m)s');
    expect(safeToken('..')).toBe('');
    // Rules from an old backup are cleaned when the command is built, not only when a token is added.
    expect(outputTemplate(ROOT, ['../../DCIM', '%(title)s'])).toBe(`${ROOT}/DCIM/%(title)s.%(ext)s`);
    const built = buildDownloadCommand(specFor('music', { tokens: ['/storage/emulated/0/DCIM', '..', '%(title)s'] }), access);
    expect(built.argv[built.argv.indexOf('-o') + 1]).toBe('storage/emulated/0/DCIM/%(title)s.%(ext)s');
    expect(destFolder(specFor('music', { tokens: ['../x', '%(title)s'] }))).toBe(`${ROOT}/x/`);
  });

  const flat = { isPlaylist: true, playlist: playlist({ folder: 'Flat — no extra folder' }) };

  it('"Flat — no extra folder" keeps the rule\'s category folder and a filename made unique by the video id', () => {
    // Without the artist/album folders, two "Intro"s from different albums
    // would otherwise land on one file and the second be skipped for good.
    expect(resolveOutputTokens(rules.find((r) => r.key === 'music')!.tokens, flat)).toEqual(['Music', '%(title)s [%(id)s]']);
    expect(resolveOutputTokens(rules.find((r) => r.key === 'video')!.tokens, flat)).toEqual(['Video', '%(title)s [%(id)s]']);
    expect(resolveOutputTokens(rules.find((r) => r.key === 'podcast')!.tokens, flat)).toEqual(['Podcasts', '%(upload_date)s - %(title)s [%(id)s]']);
  });

  it('"Flat" leaves a filename that already carries the id alone', () => {
    expect(resolveOutputTokens(['Clips', '%(uploader)s', '%(title)s-%(id)s'], flat)).toEqual(['Clips', '%(title)s-%(id)s']);
    expect(resolveOutputTokens([], flat)).toEqual(['%(title)s [%(id)s]']);
  });

  it('"Use library rule" is unchanged', () => {
    const music = rules.find((r) => r.key === 'music')!.tokens;
    expect(resolveOutputTokens(music, { isPlaylist: true, playlist: playlist({}) })).toEqual(music);
  });
});

describe('"Never overwrite" off', () => {
  it('drops -c, which --force-overwrites makes yt-dlp ignore anyway', () => {
    const argv = buildDownloadCommand(
      specFor('music', { fileFlags: { archive: true, restrict: false, nooverwrite: false, continueDl: true, partfolder: false } }),
      access,
    ).argv;
    expect(argv).toContain('--force-overwrites');
    expect(argv).not.toContain('-c');
  });
});

describe('--ignore-config in the built command', () => {
  it('is the first argument, so the preview, the copied command and the real run match', () => {
    const built = buildDownloadCommand(
      { url: 'https://www.youtube.com/watch?v=x', isPlaylist: false, presetKey: 'music', ruleKey: 'music', tokens: ['Music', '%(title)s'], extras: {}, advanced: defaultAdvancedState(), fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: true }, libraryRoot: '/lib' },
      defaultFieldState(ACCESS_FIELDS) as AccessState,
    );
    expect(built.argv[0]).toBe('--ignore-config');
    expect(commandLine(built).startsWith('yt-dlp --ignore-config ')).toBe(true);
  });
});

describe('option combinations yt-dlp cannot finish', () => {
  const base = (over: Partial<DownloadSpec> = {}): DownloadSpec => ({
    url: 'https://www.youtube.com/watch?v=x', isPlaylist: false, presetKey: 'music', ruleKey: 'music', tokens: ['Music', '%(title)s'],
    extras: {}, advanced: defaultAdvancedState(), fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: true },
    libraryRoot: '/lib', ...over,
  });
  const acc = defaultFieldState(ACCESS_FIELDS) as AccessState;
  const audio = (codec: string) => { const a = defaultAdvancedState(); a.Audio = { ...a.Audio, extract: true, audioCodec: codec }; return a; };

  it('keeps the cover as a sidecar for WAV, which cannot embed it', () => {
    const argv = buildDownloadCommand(base({ extras: { cover: true }, advanced: audio('wav (converted)') }), acc).argv;
    expect(argv).not.toContain('--embed-thumbnail');
    expect(argv).toContain('--write-thumbnail');
  });

  it('does not embed subtitles when Lyrics turns them into .lrc', () => {
    const argv = buildDownloadCommand(base({ extras: { sub: true, lyrics: true } }), acc).argv;
    expect(argv).not.toContain('--embed-subs');
    expect(argv.join(' ')).toContain('--convert-subs lrc');
  });

  it('drops the cover stream from chapter files of an extracted audio download', () => {
    const argv = buildDownloadCommand(base({ extras: { cover: true, chapters: true }, advanced: audio('opus (source, 160k)') }), acc).argv;
    expect(argv.join(' ')).toContain('--postprocessor-args SplitChapters+ffmpeg_o:-map -0:v?');
  });

  it('leaves out the throttle guard when the rate limit is at or below it', () => {
    const slow = { ...acc, rate: '500K', throttle: '500K' } as AccessState;
    expect(buildDownloadCommand(base(), slow).argv).not.toContain('--throttled-rate');
    const fast = { ...acc, rate: '4M', throttle: '500K' } as AccessState;
    expect(buildDownloadCommand(base(), fast).argv).toContain('--throttled-rate');
  });
});
