// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

// Builds the exact argv yt-dlp runs with, plus drawer segments. Shared by main (spawn) and renderer
// (live preview), so the preview always matches what really runs.
import { ACCESS_FIELDS, ADV_FIELDS, FILE_FLAG_DEFS } from './fields';
import { EXTRAS } from './defaults';
import type {
  AccessState, BuiltCommand, CommandSegment, DownloadSpec, FieldDef, FieldState, FieldValue, PlaylistOptions,
  SelectFieldDef, SelectOption,
} from './types';

/** The option a stored select value stands for; an unknown label resolves to the field's default.
 *  Args, notes and the inherit check all go through here, so they agree on the option. */
function selectedOption(def: SelectFieldDef, value: FieldValue | undefined): SelectOption | undefined {
  return (typeof value === 'string' ? def.options.find((o) => o.label === value) : undefined)
    ?? def.options.find((o) => o.label === def.default);
}

function fieldArgs(def: FieldDef, value: FieldValue | undefined): string[] {
  if (def.type === 'toggle') return value ? def.args : [];
  if (def.type === 'text') return def.argsFor(typeof value === 'string' ? value : '');
  return selectedOption(def, value)?.args ?? [];
}

function fieldNote(def: FieldDef, value: FieldValue | undefined): string {
  const display =
    def.type === 'toggle' ? (value ? 'on' : 'off')
    : def.type === 'text' ? (typeof value === 'string' && value.trim() ? value.trim() : '(not set)')
    : selectedOption(def, value)?.label ?? def.default;
  return def.note.replace('{value}', display);
}

function isInherit(def: FieldDef, value: FieldValue | undefined): boolean {
  return def.type === 'select' && !!selectedOption(def, value)?.inherit;
}

/** Readability-only quoting for drawer segments (spaces, empty values like --proxy "").
 *  Not shell-safe; the copied command uses shellQuote. */
function quoteForDisplay(arg: string): string {
  return arg === '' || /[\s"]/.test(arg) ? '"' + arg.replace(/"/g, '\\"') + '"' : arg;
}

/** POSIX single-quoting for any non-trivial argument, so a pasted command runs exactly this argv
 *  (templates carry ( ) | >, URLs carry &, paths may carry spaces or a leading ~). */
export function shellQuote(arg: string): string {
  if (/^[A-Za-z0-9_@%+:,./-][A-Za-z0-9_@%+=:,./-]*$/.test(arg)) return arg;
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** Splits a static flag list into options (flag plus its values) for per-option dedup.
 *  Only for argv this file owns (EXTRAS): a user value starting with '-' would be misread. */
function optionGroups(args: string[]): string[][] {
  const groups: string[][] = [];
  for (const a of args) {
    if (a.startsWith('-') || !groups.length) groups.push([a]);
    else groups[groups.length - 1].push(a);
  }
  return groups;
}

/** The --playlist-items value. yt-dlp rejects whitespace and empty entries in it,
 *  so spaces and stray commas are stripped. */
export function playlistItems(pl: Pick<PlaylistOptions, 'range'>): string {
  return (pl.range ?? '').replace(/\s+/g, '').split(',').filter(Boolean).join(',') || '1-20';
}

/** Loudnorm can't run on a stream copy, which ExtractAudio does when the codec matches, so the encoder
 *  is passed explicitly ("Keep source" gets no loudnorm; opus uses 160k, not ffmpeg's 96k). */
function loudnessArgs(base: string[], audio: FieldState): string[] {
  if (base.length !== 2) return [];
  const codecDef = ADV_FIELDS.Audio.find((f) => f.id === 'audioCodec')!;
  const qualityDef = ADV_FIELDS.Audio.find((f) => f.id === 'audioQuality')!;
  const codec = fieldArgs(codecDef, audio.audioCodec)[1];
  const quality = fieldArgs(qualityDef, audio.audioQuality)[1] ?? '0';
  const kbps = /^(\d+)K$/i.exec(quality)?.[1];
  const bitrate = kbps ? ['-b:a', `${kbps}k`] : [];
  const encoder =
    codec === 'opus' ? ['-c:a', 'libopus', '-b:a', `${kbps ?? 160}k`]
    : codec === 'm4a' ? ['-c:a', 'aac', ...bitrate]
    : codec === 'mp3' ? ['-c:a', 'libmp3lame', ...(kbps ? bitrate : ['-q:a', quality])]
    : codec === 'flac' ? ['-c:a', 'flac']
    : codec === 'wav' ? ['-c:a', 'pcm_s16le']
    : null;
  return encoder ? [base[0], `${base[1]} ${encoder.join(' ')}`] : [];
}

function rateBytes(value: string | undefined): number {
  const m = /^(\d+(?:\.\d+)?)([KMG]?)$/i.exec(value ?? '');
  if (!m) return Infinity;
  return parseFloat(m[1]) * 1024 ** ' KMG'.indexOf((m[2] || ' ').toUpperCase());
}

export function joinPath(...parts: string[]): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p, i) => (i === 0 ? p.replace(/\/+$/, '') : p.replace(/^\/+|\/+$/g, '')))
    .join('/');
}

export function archivePath(libraryRoot: string): string {
  return joinPath(libraryRoot, 'archive.txt');
}

const FALLBACK_FILENAME = '%(title)s [%(id)s]';

/** A rule token as a path inside the library folder. A typed "../../Pictures", "/home/me/Pictures",
 *  "C:\\Users" or "~/x" would otherwise send downloads outside it (yt-dlp lets an absolute -o override -P):
 *  backslashes become "/", and empty, "." and ".." parts, drive letters and a leading "~" are dropped.
 *  Each part is trimmed, so "Documentaries / %(uploader)s" makes no folders ending or starting in a space. */
export function safeToken(token: string): string {
  return token
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim().replace(/^~+/, '').trim())
    .filter((part) => part && part !== '.' && part !== '..' && !/^[A-Za-z]:$/.test(part))
    .join('/');
}

/** The last token is the filename; a rule that is empty or ends in a plain folder gets a fallback,
 *  or every download would map to the same file. */
function withFilename(tokens: string[]): string[] {
  const real = tokens.map(safeToken).filter(Boolean);
  const last = real[real.length - 1];
  return last && last.includes('%(') ? real : [...real, FALLBACK_FILENAME];
}

/** Applies the playlist-folder choice to the output path tokens. */
export function resolveOutputTokens(baseTokens: string[], spec: Pick<DownloadSpec, 'isPlaylist' | 'playlist'>): string[] {
  if (spec.isPlaylist && spec.playlist?.folder === 'One folder named after the playlist') {
    return ['%(playlist)s', ...withFilename(baseTokens)];
  }
  if (spec.isPlaylist && spec.playlist?.folder === 'Flat — no extra folder') {
    // Keep the rule's leading plain folders (its category, e.g. "Music")
    // and the filename; drop the per-item %(...)s folders in between.
    const tokens = withFilename(baseTokens);
    const lead: string[] = [];
    for (const t of tokens.slice(0, -1)) {
      if (t.includes('%(')) break;
      lead.push(t);
    }
    return [...lead, uniqueFilename(tokens[tokens.length - 1])];
  }
  return baseTokens;
}

/** Flattened, same-titled items would share one file and the second would be archived but never
 *  fetched; the video id keeps each name distinct. */
function uniqueFilename(token: string): string {
  return /%\(id\b/.test(token) ? token : `${token} [%(id)s]`;
}

/** The rule as a template relative to the library root. */
export function relativeTemplate(tokens: string[]): string {
  return withFilename(tokens).join('/') + '.%(ext)s';
}

export function outputTemplate(libraryRoot: string, tokens: string[]): string {
  return joinPath(libraryRoot, relativeTemplate(tokens));
}

/** Per-chapter files: same folder and base name as the main file, relative to the library root. */
export function chapterTemplate(tokens: string[]): string {
  const t = withFilename(tokens);
  return [...t.slice(0, -1), `${t[t.length - 1]} - %(section_number)03d %(section_title)s`].join('/') + '.%(ext)s';
}

/** The folder a job's file will land in (everything but the final filename token). */
export function destFolder(spec: Pick<DownloadSpec, 'libraryRoot' | 'tokens' | 'isPlaylist' | 'playlist'>): string {
  const tokens = withFilename(resolveOutputTokens(spec.tokens, spec));
  return joinPath(spec.libraryRoot, tokens.slice(0, -1).join('/')) + '/';
}

export function buildDownloadCommand(spec: DownloadSpec, access: AccessState): BuiltCommand {
  const segments: CommandSegment[] = [{ text: 'yt-dlp', kind: 'bin' }];
  const argv: string[] = [];
  const seen = new Set<string>();

  // One call = one segment in the drawer. Dedup is per option (a flag plus
  // its values), so two chips that both need --write-subs send it once.
  const pushGroups = (groups: string[][], note?: string) => {
    const fresh = groups.filter((g) => {
      if (!g.length) return false;
      // \u0000 can't appear in an argv token, so different flag pairs never share a key.
      const key = g.join('\u0000');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!fresh.length) return;
    const args = fresh.flat();
    argv.push(...args);
    segments.push({ text: args.map(quoteForDisplay).join(' '), kind: 'flag', note });
  };
  const push = (args: string[], note?: string) => pushGroups([args], note);

  push(['--ignore-config'], 'config files are not read, so this command is everything that runs');

  // With -x, Video tab flags are skipped (a remux would rewrap the extracted audio file);
  // without it, the Audio tab's codec/quality/loudness are skipped, as they only apply to -x.
  const extractingAudio = spec.advanced.Audio.extract === true;
  // Subtitle download/embed flags come from the chips (EXTRAS); these fields only matter while one is on.
  const subtitleFields = new Set(['subLangs', 'autoSubs', 'convertSubs']);
  const fetchingSubs = !!(spec.extras.sub || spec.extras.lyrics);
  const tabsToApply = extractingAudio ? (['Audio', 'Subs'] as const) : (['Video', 'Audio', 'Subs'] as const);
  for (const tab of tabsToApply) {
    const sortKeys: string[] = [];
    const sortNotes: string[] = [];
    for (const def of ADV_FIELDS[tab]) {
      if (subtitleFields.has(def.id) && !fetchingSubs) continue;
      // The Lyrics chip converts to lrc itself; a second --convert-subs would contradict it.
      if (def.id === 'convertSubs' && (extractingAudio || spec.extras.lyrics)) continue;
      if (!extractingAudio && tab === 'Audio' && (def.id === 'audioCodec' || def.id === 'audioQuality' || def.id === 'loudness')) continue;
      const value = spec.advanced[tab][def.id];
      const args = def.id === 'loudness' ? loudnessArgs(fieldArgs(def, value), spec.advanced.Audio) : fieldArgs(def, value);
      if (args[0] === '-S') {
        sortKeys.push(...args.slice(1));
        sortNotes.push(fieldNote(def, value));
        continue;
      }
      push(args, fieldNote(def, value));
    }
    // One combined -S in field order: yt-dlp puts each later -S in front of earlier ones.
    if (sortKeys.length) push(['-S', sortKeys.join(',')], sortNotes.join('; '));
  }

  // Network: the per-download choice wins; inherit or blank falls back to Settings → Access & network.
  // Settings values must be in argv, since --ignore-config skips the config file.
  for (const def of ADV_FIELDS.Network) {
    const value = spec.advanced.Network[def.id];
    const blankText = def.type === 'text' && !(typeof value === 'string' && value.trim());
    if (isInherit(def, value) || blankText) {
      const accessDef = ACCESS_FIELDS.find((a) => a.id === def.id);
      if (accessDef) push(fieldArgs(accessDef, access[def.id]), fieldNote(accessDef, access[def.id]));
    } else {
      push(fieldArgs(def, value), fieldNote(def, value));
    }
  }
  // Access-only fields with no per-download override.
  for (const def of ACCESS_FIELDS) {
    if (ADV_FIELDS.Network.some((n) => n.id === def.id)) continue;
    const args = fieldArgs(def, access[def.id]);
    // A rate limit at or below the throttle floor would trip the guard over and over.
    const rate = argv.includes('-r') ? rateBytes(argv[argv.indexOf('-r') + 1]) : Infinity;
    if (args[0] === '--throttled-rate' && rate <= rateBytes(args[1])) continue;
    push(args, fieldNote(def, access[def.id]));
  }

  const codecDef = ADV_FIELDS.Audio.find((f) => f.id === 'audioCodec')!;
  const toWav = extractingAudio && fieldArgs(codecDef, spec.advanced.Audio.audioCodec).includes('wav');
  for (const extra of EXTRAS) {
    if (!spec.extras[extra.key]) continue;
    if (extra.key === 'cover' && toWav) {
      push(['--write-thumbnail'], "WAV can't hold artwork, so the cover is saved next to the file");
      continue;
    }
    let groups = optionGroups(extra.args);
    // An .lrc can't be muxed into a video, so with Lyrics on the subtitles stay separate files.
    if (extra.key === 'sub' && spec.extras.lyrics) groups = groups.filter((g) => g[0] !== '--embed-subs');
    pushGroups(groups, extra.note);
  }
  // Chapter files are stream copies; an embedded cover is a picture stream audio containers can't take.
  if (extractingAudio && argv.includes('--split-chapters') && argv.includes('--embed-thumbnail')) {
    push(['--postprocessor-args', 'SplitChapters+ffmpeg_o:-map -0:v?'], 'chapter files leave out the cover picture');
  }

  if (spec.isPlaylist && spec.playlist) {
    const pl = spec.playlist;
    if (pl.mode === 'all') push(['--yes-playlist'], 'treat the link as a playlist, not the single video in it');
    if (pl.mode === 'range') push(['--playlist-items', playlistItems(pl)], 'only these positions in the playlist');
    // The archive alone makes these "only new": it skips known ids and carries on, whatever the order.
    if (pl.mode === 'new' || pl.mode === 'watch') {
      push(['--download-archive', archivePath(spec.libraryRoot)], 'ids already fetched are skipped; everything else downloads');
    }
    if (pl.order === 'Reverse (oldest first)') push(['--playlist-reverse'], 'start at the oldest item');
    if (pl.order === 'Random') push(['--playlist-random'], 'shuffle the order');
  }

  for (const def of FILE_FLAG_DEFS) {
    const on = spec.fileFlags[def.id as keyof typeof spec.fileFlags];
    if (def.id === 'archive') {
      if (on) push(['--download-archive', archivePath(spec.libraryRoot)], def.note);
      continue;
    }
    if (def.id === 'nooverwrite') {
      // Always one of the two: yt-dlp's default keeps the file but may re-run postprocessors on it,
      // which can make ffmpeg fail to write the output.
      // --no-post-overwrites: converting audio (-x) would otherwise replace an existing file of the same name.
      push(on ? ['--no-overwrites', '--no-post-overwrites'] : ['--force-overwrites'], on ? def.note : 'existing files are always redone from scratch, never half-skipped (partial downloads restart too)');
      continue;
    }
    // --force-overwrites implies --no-continue in yt-dlp, so -c would be ignored.
    if (def.id === 'continueDl' && !spec.fileFlags.nooverwrite) continue;
    if (!on) continue;
    push(def.args, def.note);
  }

  const trim = ADV_FIELDS.Files.find((f) => f.id === 'trim')!;
  push(fieldArgs(trim, spec.advanced.Files.trim), fieldNote(trim, spec.advanced.Files.trim));

  const sponsorblock = ADV_FIELDS.Segments.find((f) => f.id === 'sponsorblock')!;
  push(fieldArgs(sponsorblock, spec.advanced.Segments.sponsorblock), fieldNote(sponsorblock, spec.advanced.Segments.sponsorblock));

  // Clip start/end are separate fields but yt-dlp takes one range, so they are read together here.
  const clipStart = typeof spec.advanced.Segments.clipStart === 'string' ? spec.advanced.Segments.clipStart.trim() : '';
  const clipEnd = typeof spec.advanced.Segments.clipEnd === 'string' ? spec.advanced.Segments.clipEnd.trim() : '';
  if (clipStart || clipEnd) {
    push(['--download-sections', `*${clipStart || '0'}-${clipEnd || 'inf'}`], `only ${clipStart || 'the start'} to ${clipEnd || 'the end'} is kept`);
    push(['--force-keyframes-at-cuts'], 're-encodes just enough to cut exactly on the times above');
  }

  const tokens = resolveOutputTokens(spec.tokens, spec);
  // -P keeps the root out of the template, so --trim-filenames only shortens the rule's part.
  push(['-P', spec.libraryRoot.trim().replace(/\/+$/, '') || '/'], 'the library folder');
  push(['-o', relativeTemplate(tokens)], 'the library rule, as an output template');
  if (argv.includes('--split-chapters')) {
    push(['-o', 'chapter:' + chapterTemplate(tokens)], 'per-chapter files land next to the full one');
  }

  segments.push({ text: spec.url || 'URL', kind: 'url', note: 'the link you pasted' });
  argv.push(spec.url);

  const notes = segments
    .filter((s): s is CommandSegment & { note: string } => s.kind === 'flag' && !!s.note)
    .map((s) => ({ flag: s.text.split(' ')[0], note: s.note }));

  return { argv, segments, notes };
}

/** Args for the given access ids, a per-download Network value winning over Settings as in downloads. */
export function accessArgs(ids: string[], access: AccessState, network?: FieldState): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const accessDef = ACCESS_FIELDS.find((a) => a.id === id);
    const netDef = ADV_FIELDS.Network.find((n) => n.id === id);
    const value = network?.[id];
    const blankText = netDef?.type === 'text' && !(typeof value === 'string' && value.trim());
    if (netDef && network && !isInherit(netDef, value) && !blankText) out.push(...fieldArgs(netDef, value));
    else if (accessDef) out.push(...fieldArgs(accessDef, access[id]));
  }
  return out;
}

/** The copy-pasteable command: the real argv, shell-quoted (not the drawer's display text). */
export function commandLine(built: BuiltCommand): string {
  return ['yt-dlp', ...built.argv].map(shellQuote).join(' ');
}
