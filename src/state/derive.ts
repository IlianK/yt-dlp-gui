// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

// Turns the raw store into the display-ready view objects each screen maps over.
import { ACCESS_FIELDS, ADV_FIELDS, FILE_FLAG_DEFS } from '@shared/fields';
import { EXTRAS, PALETTE_TOKENS, SAMPLE_VALUES, builtinPresets } from '@shared/defaults';
import { formatBytes } from '@shared/format';
import { archivePath, buildDownloadCommand, commandLine, outputTemplate, resolveOutputTokens } from '@shared/commandBuilder';
import { ADV_TABS } from '@shared/types';
import type {
  AccessState, AdvancedState, AdvTab, DownloadSpec, FieldDef, FieldValue, FileFlagsState, LibraryRule, Preset, QueueJob, ResolvedMeta,
} from '@shared/types';
import type { DragEvent } from 'react';
import type { YtDlpGuiStore } from './store';

export const MUTED = 'color-mix(in srgb, #e9e9ed 62%, transparent)';
const ACCENT_SOFT = 'color-mix(in srgb, #9184d9 16%, transparent)';

export function deriveNav(st: YtDlpGuiStore) {
  const running = st.queue.filter((q) => q.status === 'run' || q.status === 'wait').length;
  const items: { id: YtDlpGuiStore['screen']; label: string; icon: string; badge?: string }[] = [
    { id: 'download', label: 'Download', icon: 'ph-download-simple' },
    { id: 'queue', label: 'Queue', icon: 'ph-list-checks', badge: running ? String(running) : undefined },
    { id: 'library', label: 'Library rules', icon: 'ph-folders' },
    { id: 'presets', label: 'Presets', icon: 'ph-sliders-horizontal' },
    { id: 'history', label: 'History', icon: 'ph-clock-counter-clockwise' },
    { id: 'settings', label: 'Settings', icon: 'ph-gear' },
  ];
  return items.map((n) => ({
    ...n,
    go: () => st.setScreen(n.id),
    bg: st.screen === n.id ? ACCENT_SOFT : 'transparent',
    fg: st.screen === n.id ? '#d2cefd' : MUTED,
    ring: st.screen === n.id ? 'inset 0 0 0 1px color-mix(in srgb, #9184d9 45%, transparent)' : 'none',
  }));
}

export function derivePresetChips(st: YtDlpGuiStore) {
  return st.presets.map((p) => ({
    key: p.key,
    label: p.label,
    icon: p.icon,
    pick: () => st.pickPreset(p.key),
    border: st.draft.presetKey === p.key ? '#9184d9' : 'color-mix(in srgb, #e9e9ed 16%, transparent)',
    fg: st.draft.presetKey === p.key ? '#d2cefd' : MUTED,
  }));
}

const BUILTIN_PRESET_KEYS = new Set(builtinPresets().map((p) => p.key));

/** Built-in presets the user has deleted — what "Restore built-in presets" would bring back. */
export function missingBuiltinPresets(st: YtDlpGuiStore): Preset[] {
  const have = new Set(st.presets.map((p) => p.key));
  return builtinPresets().filter((p) => !have.has(p.key));
}

export function derivePresetCards(st: YtDlpGuiStore) {
  const globalFlags = globalFlagTexts(st);
  return st.presets.map((p) => ({
    key: p.key,
    label: p.label,
    icon: p.icon,
    body: p.body,
    ...presetFlagChips(st, p, globalFlags),
    state: st.settings.activePreset === p.key ? 'Active' : 'Saved',
    tagClass: st.settings.activePreset === p.key ? 'tag-accent' : 'tag-neutral',
    ring: st.settings.activePreset === p.key ? 'inset 0 0 0 1px #9184d9' : 'var(--shadow-sm)',
    use: () => {
      st.pickPreset(p.key);
      st.setScreen('download');
    },
    edit: () => st.editPreset(p.key),
    duplicate: () => st.duplicatePreset(p.key),
    remove: () => st.deletePreset(p.key),
    resettable: BUILTIN_PRESET_KEYS.has(p.key),
    reset: () => st.resetPresetToDefault(p.key),
    renaming: st.renamingPresetKey === p.key,
    renameValue: st.renamingPresetKey === p.key ? st.renamingValue : p.label,
    startRename: () => st.startRenamePreset(p.key),
    setRenameValue: (v: string) => st.setRenamingValue(v),
    commitRename: () => st.commitRenamePreset(),
    cancelRename: () => st.cancelRenamePreset(),
    editingBody: st.editingBodyKey === p.key,
    editBodyValue: st.editingBodyKey === p.key ? st.editingBodyValue : p.body,
    startEditBody: () => st.startEditBody(p.key),
    setEditBodyValue: (v: string) => st.setEditBodyValue(v),
    commitEditBody: () => st.commitEditBody(),
    cancelEditBody: () => st.cancelEditBody(),
  }));
}

/** Same quoting the command drawer uses, so a chip or hint reads exactly
 *  like the matching part of the command. */
export function argsText(args: string[]): string {
  return args.map((a) => (/[\s"]/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a)).join(' ');
}

/** The option label a stored select value stands for; an unknown label means the field's default,
 *  the same lookup buildDownloadCommand does. */
function selectedLabel(def: FieldDef, value: FieldValue | undefined): string {
  if (def.type !== 'select') return typeof value === 'string' ? value : '';
  return typeof value === 'string' && def.options.some((o) => o.label === value) ? value : def.default;
}

/** The argv a field contributes for a value — the same lookup buildDownloadCommand does. */
function optionArgs(def: FieldDef, value: FieldValue | undefined): string[] {
  if (def.type === 'toggle') return value ? def.args : [];
  if (def.type === 'text') return def.argsFor(typeof value === 'string' ? value : '');
  const label = selectedLabel(def, value);
  return def.options.find((o) => o.label === label)?.args ?? [];
}

function accessArgs(st: YtDlpGuiStore, id: string): string[] {
  const def = ACCESS_FIELDS.find((a) => a.id === id);
  return def ? optionArgs(def, st.settings.access[id]) : [];
}

/** Command parts that come from Settings and Library rules rather than from
 *  a preset — identical on every preset card, so not worth a chip. */
function globalFlagTexts(st: YtDlpGuiStore): Set<string> {
  const out = new Set<string>();
  for (const def of ACCESS_FIELDS) {
    const args = accessArgs(st, def.id);
    if (args.length) out.add(argsText(args));
  }
  for (const def of FILE_FLAG_DEFS) out.add(argsText(def.args));
  out.add('--force-overwrites');
  out.add('--ignore-config');
  out.add(argsText(['--download-archive', archivePath(st.settings.libraryRoot)]));
  return out;
}

const PRESET_CHIP_LIMIT = 6;

/** A preset card's flag chips, taken from the command that preset really builds,
 *  minus the parts every preset shares. */
function presetFlagChips(st: YtDlpGuiStore, p: Preset, globalFlags: Set<string>) {
  const rule = st.rules.find((r) => r.key === p.ruleKey) ?? st.rules[0];
  const built = buildDownloadCommand(
    {
      url: '', isPlaylist: false, presetKey: p.key, ruleKey: rule?.key ?? p.ruleKey, tokens: rule?.tokens ?? [],
      extras: p.extras, advanced: p.advanced, fileFlags: st.settings.fileFlags, libraryRoot: st.settings.libraryRoot,
    },
    st.settings.access,
  );
  const all = built.segments
    .filter((seg) => seg.kind === 'flag' && !/^-[oP] /.test(seg.text) && !globalFlags.has(seg.text))
    .map((seg) => seg.text);
  return { flags: all.slice(0, PRESET_CHIP_LIMIT), moreFlags: all.slice(PRESET_CHIP_LIMIT) };
}

/** Rough playlist size from total duration and target format; --flat-playlist carries no per-video size.
 *  Returned without a "~": the caller marks it as approximate. */
export function approxPlaylistSize(st: YtDlpGuiStore): string | null {
  if (st.resolved?.kind !== 'playlist' || !st.resolved.totalDurationSec) return null;
  const adv = st.draft.advanced;
  let kbps: number;
  if (adv.Audio.extract) {
    const codec = typeof adv.Audio.audioCodec === 'string' ? adv.Audio.audioCodec : '';
    const quality = typeof adv.Audio.audioQuality === 'string' ? adv.Audio.audioQuality : '';
    // Matches the stored option label ('320 kbps'), not the '320K' argv value.
    const explicitKbps = /^(\d+) kbps$/.exec(quality);
    kbps =
      codec.startsWith('flac') ? 900
      : codec.startsWith('wav') ? 1411
      // No conversion happens, so the quality setting doesn't apply.
      : codec === 'Keep source' ? 160
      : explicitKbps ? Number(explicitKbps[1])
      : quality.startsWith('2') ? 128 : quality.startsWith('5') ? 96 : /opus|m4a|aac/.test(codec) ? 160 : 192;
  } else {
    const res = typeof adv.Video.resolution === 'string' ? adv.Video.resolution : '';
    kbps = res === '1080p' ? 4500 : res === '720p' ? 2500 : res === '480p' ? 1200 : res === '360p' ? 700 : res === 'Smallest file' ? 600 : 6000;
  }
  const bytes = (st.resolved.totalDurationSec * kbps * 1000) / 8;
  return formatBytes(bytes);
}

/** Which format row (audio as-is / converted / video + audio) the draft's Audio settings amount to.
 *  Derived rather than stored, so the radio can never disagree with the command. */
export function formatIndexFor(advanced: AdvancedState): number {
  if (advanced.Audio.extract !== true) return 2;
  return advanced.Audio.audioCodec === 'Keep source' ? 0 : 1;
}

/** The codec the "converted" row stands for: the draft's own when it already
 *  converts (Podcast's m4a, say), otherwise the opus that picking it sets. */
export function convertedAudioCodec(advanced: AdvancedState): string {
  const codec = advanced.Audio.audioCodec;
  return typeof codec === 'string' && codec !== 'Keep source' ? codec : 'opus (source, 160k)';
}

export function deriveFormats(st: YtDlpGuiStore) {
  if (!st.resolved || st.resolved.kind !== 'single') return [];
  const selected = formatIndexFor(st.draft.advanced);
  const codecDef = ADV_FIELDS.Audio.find((f) => f.id === 'audioCodec');
  return st.resolved.formats.map((f, i) => ({
    ...f,
    code: i === 1 && codecDef ? argsText(['-x', ...optionArgs(codecDef, convertedAudioCodec(st.draft.advanced))]) : f.code,
    on: selected === i,
    pick: () => st.pickFormat(i),
    bg: selected === i ? ACCENT_SOFT : 'transparent',
  }));
}

export function deriveExtraChips(st: YtDlpGuiStore) {
  return EXTRAS.map((e) => {
    const on =
      e.key === 'dupe' ? st.settings.fileFlags.archive
      : e.key === 'sponsor' ? (st.draft.advanced.Segments.sponsorblock ?? 'Off') !== 'Off'
      : !!st.draft.extras[e.key];
    return {
      key: e.key,
      label: e.label,
      icon: e.icon,
      toggle: () => {
        if (e.key === 'dupe') st.setFileFlag('archive', !on);
        else if (e.key === 'sponsor') st.setAdvField('Segments', 'sponsorblock', on ? 'Off' : 'Sponsor segments');
        else st.toggleExtra(e.key);
      },
      bg: on ? ACCENT_SOFT : 'transparent',
      border: on ? '#796cbf' : 'color-mix(in srgb, #e9e9ed 14%, transparent)',
      fg: on ? '#d2cefd' : MUTED,
    };
  });
}

export function activeRule(st: YtDlpGuiStore): LibraryRule {
  return st.rules.find((r) => r.key === st.activeRuleKey) ?? st.rules[0];
}

export function derivePathChips(st: YtDlpGuiStore) {
  const rule = activeRule(st);
  return rule.tokens.map((t, i) => {
    const literal = t.indexOf('%(') === -1;
    return {
      label: t,
      bg: literal ? 'color-mix(in srgb, #e9e9ed 8%, transparent)' : 'var(--color-accent-900)',
      fg: literal ? '#cfd3e5' : 'var(--color-accent-200)',
      border: st.dragIndex === i ? '#9184d9' : literal ? 'color-mix(in srgb, #e9e9ed 18%, transparent)' : 'color-mix(in srgb, #9184d9 40%, transparent)',
      dragStart: () => st.setDragIndex(i),
      // Fires on every drag end, dropped or cancelled — dragIndex is shared
      // with the Queue rows, so a stale one would dim a queue row there.
      dragEnd: () => st.setDragIndex(null),
      dragOver: (e: DragEvent) => e.preventDefault(),
      drop: (e: DragEvent) => {
        e.preventDefault();
        if (st.dragIndex === null || st.dragIndex === i) return;
        st.reorderToken(st.dragIndex, i);
      },
      remove: () => st.removeToken(i),
    };
  });
}

export function deriveTokenPalette(st: YtDlpGuiStore) {
  const tokens = PALETTE_TOKENS.map((t) => ({ label: t, add: () => st.addToken(t) }));
  // Offers the rule's own folder name (e.g. "Music") when it's missing from the path,
  // since it has no palette entry of its own to add it back with.
  const rule = activeRule(st);
  if (!rule.tokens.includes(rule.label)) {
    tokens.unshift({ label: rule.label, add: () => st.addToken(rule.label) });
  }
  return tokens;
}

export function deriveRuleTabs(st: YtDlpGuiStore) {
  return st.rules.map((r) => ({
    key: r.key,
    label: r.label,
    icon: r.icon,
    pick: () => st.pickRuleTab(r.key),
    border: st.activeRuleKey === r.key ? '#9184d9' : 'color-mix(in srgb, #e9e9ed 16%, transparent)',
    fg: st.activeRuleKey === r.key ? '#d2cefd' : MUTED,
    removable: r.removable,
    remove: () => st.removeRule(r.key),
  }));
}

function substitutePath(root: string, tokens: string[], valueFor: (token: string) => string, ext: string) {
  // The trailing %(ext)s must be swapped first: the generic field regex below would match it too.
  const withExt = outputTemplate(root, tokens).replace(/\.%\(ext\)s$/, '.' + ext);
  // Also matches %(a,b)s alternatives and %(a|default)s defaults, which the built-in rules use
  // so yt-dlp never prints a literal "NA".
  return withExt.replace(/%\([^)]+\)s/g, valueFor);
}

export function substitutedExample(root: string, tokens: string[], sample: Record<string, string> = SAMPLE_VALUES, ext = 'ext') {
  return substitutePath(root, tokens, (m) => sample[m] || m.replace(/[%()]/g, ''), ext);
}

export function deriveLibraryExample(st: YtDlpGuiStore) {
  return substitutedExample(st.settings.libraryRoot, activeRule(st).tokens);
}

/** A field value as yt-dlp writes it into a path: "/" and "\" become "⧸"/"⧹",
 *  or "_" with --restrict-filenames. */
export function pathSafeValue(value: string, restrict: boolean): string {
  return value.replace(/[/\\]/g, (ch) => (restrict ? '_' : ch === '/' ? '⧸' : '⧹'));
}

/** The metadata fields the probe actually told us, by yt-dlp field name. */
function knownFields(meta: ResolvedMeta, restrict: boolean): Record<string, string> {
  const raw: Record<string, string> = {};
  // The probe's "Unknown" placeholders and its site-name fallback (extractor_key)
  // aren't real uploader values.
  if (meta.uploader && !/^Unknown( uploader)?$/.test(meta.uploader) && meta.uploader !== meta.site) {
    raw.uploader = meta.uploader;
    raw.channel = meta.uploader;
  }
  if (meta.kind === 'single') {
    raw.title = meta.title;
    if (meta.videoId) raw.id = meta.videoId;
    // `date` is the probe's display form ("Aug 2026"), so only the year survives.
    const year = /(\d{4})$/.exec(meta.date)?.[1];
    if (year) raw['upload_date>%Y'] = year;
  } else {
    raw.playlist = meta.title;
    raw.playlist_title = meta.title;
  }
  const known: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) known[k] = pathSafeValue(v, restrict);
  return known;
}

/** Renders one %(...)s field as yt-dlp would: the first known alternative, else its |default,
 *  else a <placeholder> for a value only the download will know. */
export function previewField(token: string, known: Record<string, string>): string {
  const inner = token.slice(2, -2);
  const bar = inner.indexOf('|');
  const fields = (bar === -1 ? inner : inner.slice(0, bar)).split(',').map((f) => f.trim());
  for (const f of fields) {
    if (known[f]) return known[f];
  }
  if (bar !== -1) return inner.slice(bar + 1);
  const [name, fmt] = fields[0].split('>');
  return `<${fmt === '%Y' ? 'year' : name}>`;
}

/** The file extension the current draft will most likely produce. */
export function guessExtension(st: YtDlpGuiStore): string {
  const adv = st.draft.advanced;
  if (adv.Audio.extract === true) {
    const codec = typeof adv.Audio.audioCodec === 'string' ? adv.Audio.audioCodec : '';
    const converted = /^(opus|m4a|mp3|flac|wav)/.exec(codec)?.[1];
    if (converted) return converted;
    // "Keep source": whatever the best audio stream already is.
    const source = st.resolved?.kind === 'single' ? st.resolved.formats[0]?.code ?? '' : '';
    return /mp4a|aac/.test(source) ? 'm4a' : /vorbis/.test(source) ? 'ogg' : /mp3/.test(source) ? 'mp3' : 'opus';
  }
  const container = typeof adv.Video.container === 'string' ? adv.Video.container : '';
  if (container.startsWith('mkv')) return 'mkv';
  if (container.startsWith('mp4')) return 'mp4';
  // Left as downloaded, yt-dlp merges into webm when the streams fit it
  // (vp9/av01 + opus, the usual pick) and mkv when they don't (h264 + opus).
  return typeof adv.Video.codec === 'string' && adv.Video.codec.startsWith('h264') ? 'mkv' : 'webm';
}

export function deriveDownloadExample(st: YtDlpGuiStore) {
  const isPlaylist = st.resolved?.kind === 'playlist';
  const tokens = resolveOutputTokens(activeRule(st).tokens, { isPlaylist, playlist: st.draft.playlist });
  if (!st.resolved) return substitutedExample(st.settings.libraryRoot, tokens, SAMPLE_VALUES, guessExtension(st));
  const known = knownFields(st.resolved, st.settings.fileFlags.restrict);
  return substitutePath(st.settings.libraryRoot, tokens, (m) => previewField(m, known), guessExtension(st));
}

// ── Advanced modal fields ───────────────────────────────────────────────

export interface ViewField {
  id: string;
  label: string;
  flagHint: string;
  isToggle: boolean;
  isSelect: boolean;
  isText: boolean;
  value: string;
  on: boolean;
  options: string[];
  placeholder: string;
  toggle: () => void;
  set: (v: string) => void;
  trackBg: string;
  border: string;
  knobBg: string;
  justify: string;
}

function viewFieldFromDef(def: FieldDef, value: string | boolean | undefined, onSet: (v: string | boolean) => void, flagHint: string): ViewField {
  const on = def.type === 'toggle' ? !!value : false;
  return {
    id: def.id,
    label: def.label,
    flagHint,
    isToggle: def.type === 'toggle',
    isSelect: def.type === 'select',
    isText: def.type === 'text',
    value: def.type === 'select' ? selectedLabel(def, value) : typeof value === 'string' ? value : '',
    on,
    options: def.type === 'select' ? def.options.map((o) => o.label) : [],
    placeholder: def.type === 'text' ? def.placeholder : '',
    toggle: () => onSet(!on),
    set: (v: string) => onSet(v),
    trackBg: on ? 'color-mix(in srgb, #9184d9 28%, transparent)' : 'transparent',
    border: on ? '#9184d9' : 'color-mix(in srgb, #e9e9ed 20%, transparent)',
    knobBg: on ? '#b5abfc' : '#75798c',
    justify: on ? 'flex-end' : 'flex-start',
  };
}

export function deriveAdvTabs(st: YtDlpGuiStore) {
  return ADV_TABS.map((label) => ({
    label,
    pick: () => st.setAdvTab(label),
    fg: st.advTab === label ? '#d2cefd' : MUTED,
    underline: st.advTab === label ? 'inset 0 -2px 0 #9184d9' : 'none',
  }));
}

const str = (v: FieldValue | undefined) => (typeof v === 'string' ? v : '');

// ── Field hints, read off the real command ──────────────────────────────
// A hint is the command diffed against one with that field neutral, so all gating comes from the builder.

interface CmdCtx {
  spec: DownloadSpec;
  access: AccessState;
}
type CtxEdit = (c: CmdCtx) => CmdCtx;

interface HintSubject {
  /** Identifies the field, so it is left out of its own "owned by another
   *  field" and "only used while" checks. */
  key: string;
  /** What the field asks for on its own, before any gating. */
  own: string[];
  /** The same command with this field adding nothing. */
  neutral: CtxEdit;
}

function flagTexts(c: CmdCtx): string[] {
  return buildDownloadCommand(c.spec, c.access).segments.filter((s) => s.kind === 'flag').map((s) => s.text);
}

function withAdv(c: CmdCtx, tab: AdvTab, id: string, value: FieldValue): CmdCtx {
  const advanced = { ...c.spec.advanced, [tab]: { ...c.spec.advanced[tab], [id]: value } };
  return { ...c, spec: { ...c.spec, advanced } };
}
function withFileFlag(c: CmdCtx, id: keyof FileFlagsState, on: boolean): CmdCtx {
  return { ...c, spec: { ...c.spec, fileFlags: { ...c.spec.fileFlags, [id]: on } } };
}
function withExtra(c: CmdCtx, key: string, on: boolean): CmdCtx {
  return { ...c, spec: { ...c.spec, extras: { ...c.spec.extras, [key]: on } } };
}
function withAccess(c: CmdCtx, id: string, value: FieldValue): CmdCtx {
  return { ...c, access: { ...c.access, [id]: value } };
}

const sameArgs = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** True when `needle` appears as a contiguous run inside `haystack`. */
function containsArgs(haystack: string[], needle: string[]): boolean {
  if (!needle.length) return false;
  for (let i = 0; i + needle.length <= haystack.length; i++) {
    if (needle.every((n, j) => haystack[i + j] === n)) return true;
  }
  return false;
}

/** A value for `def` that adds nothing, else one whose args differ from `avoid` so the diff still
 *  shows what the current value adds. Never an "inherit" option. */
function neutralValue(def: FieldDef, avoid: string[]): FieldValue {
  if (def.type === 'toggle') return false;
  if (def.type === 'text') return '';
  const opts = def.options.filter((o) => !o.inherit);
  return (opts.find((o) => !o.args.length) ?? opts.find((o) => !sameArgs(o.args, avoid)) ?? opts[0] ?? { label: def.default }).label;
}

/** Segments that are another field's own contribution (e.g. --audio-format once "Extract audio"
 *  is on): they depend on this field but aren't what it adds. */
function ownedByOthers(c: CmdCtx, skip: string): Set<string> {
  const out = new Set<string>();
  const add = (key: string, args: string[]) => {
    if (key !== skip && args.length) out.add(argsText(args));
  };
  for (const tab of ADV_TABS) {
    for (const def of ADV_FIELDS[tab]) add(`${tab}.${def.id}`, optionArgs(def, c.spec.advanced[tab][def.id]));
  }
  for (const def of FILE_FLAG_DEFS) add(`file.${def.id}`, optionArgs(def, c.spec.fileFlags[def.id as keyof FileFlagsState]));
  for (const e of EXTRAS) if (c.spec.extras[e.key]) add(`chip.${e.key}`, e.args);
  return out;
}

function contribution(c: CmdCtx, subject: HintSubject): string[] {
  const without = new Set(flagTexts(subject.neutral(c)));
  const owned = ownedByOthers(c, subject.key);
  return flagTexts(c).filter((t) => !without.has(t) && !owned.has(t));
}

/** The switches that can gate a field: each one flipped on its own. */
function gates(c: CmdCtx, skip: string): { name: string; on: boolean; flip: CtxEdit }[] {
  const out: { name: string; on: boolean; flip: CtxEdit }[] = [];
  if (skip !== 'Audio.extract') {
    const on = c.spec.advanced.Audio.extract === true;
    out.push({ name: '“Extract audio”', on, flip: (x) => withAdv(x, 'Audio', 'extract', !on) });
  }
  for (const e of EXTRAS) {
    if (!e.args.length) continue;
    const on = !!c.spec.extras[e.key];
    out.push({ name: `the “${e.label}” chip`, on, flip: (x) => withExtra(x, e.key, !on) });
  }
  for (const def of FILE_FLAG_DEFS) {
    if (skip === `file.${def.id}`) continue;
    const id = def.id as keyof FileFlagsState;
    const on = !!c.spec.fileFlags[id];
    out.push({ name: `“${def.label}”`, on, flip: (x) => withFileFlag(x, id, !on) });
  }
  return out;
}

/** Why a field that asks for something adds nothing to this command. */
function unusedReason(c: CmdCtx, subject: HintSubject): string {
  const chips = EXTRAS.filter((e) => containsArgs(e.args, subject.own));
  if (containsArgs(buildDownloadCommand(c.spec, c.access).argv, subject.own)) {
    const by = chips.find((e) => c.spec.extras[e.key]);
    return by ? `already added by the “${by.label}” chip` : 'already in the command';
  }
  const enablers: string[] = [];
  for (const g of gates(c, subject.key)) {
    if (!contribution(g.flip(c), subject).length) continue;
    if (g.on) return `not used while ${g.name} is on`;
    enablers.push(g.name);
  }
  if (enablers.length) return `only used while ${enablers.join(' or ')} is on`;
  if (chips.length) return `set by the ${chips.map((e) => `“${e.label}”`).join(' or ')} chip`;
  return 'no effect with the current settings';
}

function commandHint(c: CmdCtx, subject: HintSubject, suffix = ''): string {
  const added = contribution(c, subject);
  if (added.length) return added.join(' ') + suffix;
  return subject.own.length ? unusedReason(c, subject) : '';
}

/** What a per-download field really adds to the command right now. */
function advFlagHint(c: CmdCtx, tab: AdvTab, def: FieldDef): string {
  const value = c.spec.advanced[tab][def.id];
  const own = optionArgs(def, value);
  if (tab !== 'Network') {
    const neutral = neutralValue(def, own);
    return commandHint(c, { key: `${tab}.${def.id}`, own, neutral: (x) => withAdv(x, tab, def.id, neutral) });
  }
  // Network fields can fall back to Settings → Access & network, so "adds
  // nothing" means this field on its fallback *and* that Settings value off.
  const accessDef = ACCESS_FIELDS.find((a) => a.id === def.id);
  const fallback = def.type === 'select' ? def.options.find((o) => o.inherit)?.label ?? neutralValue(def, own) : '';
  const settingsArgs = accessDef ? optionArgs(accessDef, c.access[def.id]) : [];
  const accessNeutral = accessDef ? neutralValue(accessDef, own.length ? own : settingsArgs) : undefined;
  const subject: HintSubject = {
    key: `Network.${def.id}`,
    own,
    neutral: (x) => {
      const y = withAdv(x, 'Network', def.id, fallback);
      return accessNeutral === undefined ? y : withAccess(y, def.id, accessNeutral);
    },
  };
  return commandHint(c, subject, own.length ? '' : ' (from Settings)');
}

function fileFlagHint(c: CmdCtx, def: FieldDef): string {
  const id = def.id as keyof FileFlagsState;
  const on = c.spec.fileFlags[id];
  // Compared with the switch flipped rather than just off: "Never
  // overwrite" off adds --force-overwrites of its own.
  return commandHint(c, { key: `file.${def.id}`, own: optionArgs(def, on), neutral: (x) => withFileFlag(x, id, !on) });
}

export function deriveAdvFields(st: YtDlpGuiStore): ViewField[] {
  const tab = st.advTab;
  const ctx: CmdCtx = { spec: currentSpec(st), access: st.settings.access };
  const fields = ADV_FIELDS[tab].map((def) =>
    viewFieldFromDef(def, st.draft.advanced[tab][def.id], (v) => st.setAdvField(tab, def.id, v), advFlagHint(ctx, tab, def)),
  );
  if (tab === 'Files') {
    const fileFlagFields = FILE_FLAG_DEFS.map((def) => {
      const key = def.id as keyof typeof st.settings.fileFlags;
      const on = st.settings.fileFlags[key];
      return viewFieldFromDef(def, on, (v) => st.setFileFlag(key, v as boolean), fileFlagHint(ctx, def));
    });
    return [...fileFlagFields, ...fields];
  }
  return fields;
}

export function deriveAccessFields(st: YtDlpGuiStore): ViewField[] {
  return ACCESS_FIELDS.map((def) =>
    viewFieldFromDef(def, st.settings.access[def.id], (v) => st.setAccessField(def.id, v), argsText(accessArgs(st, def.id))),
  );
}

/** Settings' "Throttling guard" banner, worded from the values actually set
 *  rather than assuming the defaults. */
export function deriveThrottleGuard(st: YtDlpGuiStore): { state: 'on' | 'partly on' | 'off'; icon: string; text: string } {
  const value = (id: string) => {
    const def = ACCESS_FIELDS.find((a) => a.id === id);
    return def ? selectedLabel(def, st.settings.access[id]) : str(st.settings.access[id]);
  };
  const sleep = value('sleep');
  const throttle = value('throttle');
  const frag = value('frag');
  const on: string[] = [];
  const off: string[] = [];
  if (sleep && sleep !== 'None') on.push(`requests are spaced ${sleep.replace(/ random$/, '')} apart${sleep.endsWith(' random') ? ' (randomized)' : ''}`);
  else off.push("requests aren't spaced out");
  if (throttle && throttle !== 'Off') on.push(`a download that drops below ${throttle}/s restarts itself rather than crawling`);
  else off.push("a stalled download isn't restarted");
  const frags = `${frag} fragment${frag === '1' ? '' : 's'} download${frag === '1' ? 's' : ''} at a time`;
  if (!off.length) {
    return { state: 'on', icon: 'ph-shield-check', text: `Throttling guard is on: ${on.join(', and ')}; ${frags}. This is what keeps long channel runs from being cut off.` };
  }
  if (!on.length) {
    return { state: 'off', icon: 'ph-shield-slash', text: `Throttling guard is off: ${off.join(' and ')}, so long channel runs are more likely to be cut off; ${frags}.` };
  }
  return { state: 'partly on', icon: 'ph-shield', text: `Throttling guard is partly on: ${on[0]}, but ${off[0]}; ${frags}.` };
}

export function deriveFileFlagButtons(st: YtDlpGuiStore) {
  return FILE_FLAG_DEFS.map((def) => {
    const on = st.settings.fileFlags[def.id as keyof typeof st.settings.fileFlags];
    return {
      label: def.label,
      flag: def.args.join(' '),
      toggle: () => st.setFileFlag(def.id as keyof typeof st.settings.fileFlags, !on),
      mark: on ? 'ph-check-circle' : 'ph-circle',
      fg: on ? '#9184d9' : '#595d6c',
      border: on ? 'color-mix(in srgb, #9184d9 45%, transparent)' : 'transparent',
    };
  });
}

/** First line of a config yt-dlp-gui generated. Main only rewrites a file
 *  that starts with it, so any other file is the user's own. */
export const CONF_MARKER = '# generated by yt-dlp-gui';

export function deriveConfStatus(st: YtDlpGuiStore): { kind: 'none' | 'managed' | 'user'; label: string; tagClass: string } {
  const text = st.confText.replace(/^﻿/, '');
  // Reading the file gives '' for a missing, an empty and an unreadable file
  // alike, so this can't claim which one it is.
  if (!text.trim()) return { kind: 'none', label: 'empty or not written yet', tagClass: 'tag-neutral' };
  if (text.startsWith(CONF_MARKER)) return { kind: 'managed', label: 'kept in sync by yt-dlp-gui', tagClass: 'tag-accent' };
  return { kind: 'user', label: 'your own file — left alone', tagClass: 'tag-neutral' };
}

// ── Settings: engine + behaviour ────────────────────────────────────────

export function deriveEngineRows(st: YtDlpGuiStore) {
  return st.engines.map((e) => {
    const outdated = e.state === 'outdated';
    const updating = e.state === 'updating';
    const missing = e.state === 'missing';
    const unknown = e.state === 'unknown';
    return {
      key: e.key,
      name: e.name,
      role: e.role,
      icon: e.icon,
      path: e.path || '(not found)',
      channel: e.channel,
      channels: e.channels,
      // yt-dlp-gui itself has no update mechanism, so its channel choice
      // would do nothing.
      showChannel: e.key !== 'app',
      version: outdated && e.latest ? `${e.version} → ${e.latest}` : e.version,
      statusLabel: missing ? 'not found' : updating ? 'installing…' : outdated ? 'update available' : unknown ? "couldn't check" : 'up to date',
      tagClass: missing ? 'tag-neutral' : outdated || updating ? 'tag-accent' : 'tag-neutral',
      ring: outdated ? 'inset 0 0 0 1px color-mix(in srgb, #9184d9 35%, transparent)' : 'none',
      btnClass: outdated ? 'btn-primary' : 'btn-secondary',
      btnIcon: updating ? 'ph-circle-notch' : outdated ? 'ph-arrow-circle-up' : unknown ? 'ph-question' : 'ph-check',
      btnLabel: updating ? 'Installing' : outdated ? 'Update' : missing ? 'Not found' : unknown ? 'Unknown' : 'Up to date',
      disabled: missing || updating || !outdated,
      setChannel: (channel: string) => st.setEngineChannel(e.key, channel),
      update: () => st.updateEngine(e.key),
    };
  });
}

// Queue-screen toggles (notify when empty, prevent sleep); the main process acts on them, see electron/ipc.ts.
export function deriveBehaviourRows(st: YtDlpGuiStore) {
  return st.settings.behaviour.map((b) => ({
    key: b.key,
    label: b.label,
    desc: b.desc,
    flag: b.flag,
    mark: b.on ? 'ph-check-circle' : 'ph-circle',
    fg: b.on ? '#9184d9' : '#595d6c',
    border: b.on ? 'color-mix(in srgb, #9184d9 45%, transparent)' : 'color-mix(in srgb, #e9e9ed 12%, transparent)',
    toggle: () => st.toggleBehaviour(b.key),
  }));
}

// ── Queue / history ──────────────────────────────────────────────────────

const STATUS_MAP: Record<QueueJob['status'], { text: string; fg: string; icon: string; bar: string }> = {
  run: { text: 'Downloading', fg: '#d2cefd', icon: 'ph-pause', bar: 'linear-gradient(90deg, #5d5294, #b5abfc)' },
  wait: { text: 'Queued', fg: MUTED, icon: 'ph-play', bar: '#3f424d' },
  paused: { text: 'Paused', fg: MUTED, icon: 'ph-play', bar: '#3f424d' },
  done: { text: 'Done', fg: '#9397ab', icon: 'ph-folder-open', bar: '#595d6c' },
  err: { text: 'Needs attention', fg: '#b5afe8', icon: 'ph-arrow-clockwise', bar: 'repeating-linear-gradient(45deg, #5c5783, #5c5783 6px, #423e5d 6px, #423e5d 12px)' },
};

export function deriveQueueRows(st: YtDlpGuiStore) {
  return st.queue.map((q, i) => {
    const meta = STATUS_MAP[q.status];
    return {
      id: q.id,
      title: q.title,
      icon: q.icon,
      dest: q.dest,
      stage: q.error || q.stage,
      fragments: q.fragments,
      preset: q.presetLabel,
      barW: q.pct.toFixed(1) + '%',
      barBg: meta.bar,
      statusText: q.status === 'err' ? 'Needs attention' : meta.text,
      statusFg: meta.fg,
      actionIcon: q.status === 'done' ? 'ph-folder-open' : meta.icon,
      sub:
        q.status === 'run' ? `${q.speedMBs.toFixed(1)} MB/s${q.etaSeconds ? ` · ${q.etaSeconds}s left` : ''}`
        : q.status === 'done' ? 'in your library'
        : q.status === 'err' ? (q.errorIsCookies ? 'retry, or add cookies in Settings' : 'retry, or view the log for details')
        : `${Math.round(q.pct)}%`,
      ring: q.status === 'err' ? 'inset 0 0 0 1px color-mix(in srgb, #b5afe8 40%, transparent)' : 'var(--shadow-sm)',
      toggle: () => (q.status === 'done' ? st.revealJob(q.id) : st.toggleQueueJob(q.id)),
      remove: () => st.removeQueueJob(q.id),
      hasLog: q.rawLog.length > 0,
      logText: q.rawLog.join('\n'),
      // Moving a `wait` job up makes pump() start it sooner. Shares dragIndex with the Library path
      // chips; the two screens are never visible at once.
      dragging: st.dragIndex === i,
      dragStart: () => st.setDragIndex(i),
      dragEnd: () => st.setDragIndex(null),
      dragOver: (e: DragEvent) => e.preventDefault(),
      drop: (e: DragEvent) => {
        e.preventDefault();
        if (st.dragIndex === null || st.dragIndex === i) return;
        const dragged = st.queue[st.dragIndex];
        if (dragged) st.reorderQueueJob(dragged.id, i);
        st.setDragIndex(null);
      },
    };
  });
}

export function deriveQueueSummary(st: YtDlpGuiStore): string {
  const running = st.queue.filter((q) => q.status === 'run').length;
  const waiting = st.queue.filter((q) => q.status === 'wait' || q.status === 'paused').length;
  const done = st.queue.filter((q) => q.status === 'done').length;
  return `${running} running · ${waiting} queued · ${done} finished · ${st.settings.parallelSlots} parallel slots`;
}

export function deriveHistoryRows(st: YtDlpGuiStore) {
  const archiveIds = st.archiveEntries ? new Set(st.archiveEntries.map((e) => e.id)) : null;
  const scoped = st.historyScope === 'session' ? st.history.filter((h) => h.when >= st.sessionStartedAt) : st.history;
  return scoped.map((h) => ({
    ...h,
    whenLabel: formatWhen(h.when),
    again: () => st.downloadAgain(h.id),
    inArchive: !!(h.videoId && archiveIds?.has(h.videoId)),
    canRemoveFromArchive: !!h.videoId,
    removeFromArchive: () => (h.videoId ? st.removeArchiveIds([h.videoId]) : undefined),
  }));
}

export function deriveArchiveRows(st: YtDlpGuiStore) {
  // archiveMeta is written as each id lands in archive.txt and is never cleared, so it comes first;
  // History is a fallback. An id with neither was added to archive.txt outside yt-dlp-gui.
  const byVideoId = new Map(st.history.filter((h) => h.videoId).map((h) => [h.videoId as string, h]));
  return (st.archiveEntries ?? []).map((e) => {
    const meta = st.archiveMeta[e.id];
    const match = meta ?? byVideoId.get(e.id);
    return {
      id: e.id,
      extractor: e.extractor,
      title: match?.title ?? null,
      kind: match?.kind ?? null,
      dest: match?.dest ?? null,
      remove: () => st.removeArchiveIds([e.id]),
    };
  });
}

export interface GlobalSearchResult {
  category: 'Queue' | 'History' | 'Archive';
  icon: string;
  title: string;
  subtitle: string;
  go: () => void;
}

// Ctrl/Cmd+K results across Queue, History and Archive; reuses the History/Archive row derivations.
export function deriveGlobalSearchResults(st: YtDlpGuiStore, query: string): GlobalSearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const results: GlobalSearchResult[] = [];
  const goQueue = () => {
    st.setScreen('queue');
    st.closeGlobalSearch();
  };
  // Lands on the matching tab, already filtered by the same text, so the
  // result is actually on screen rather than somewhere in a long list.
  const goHistoryView = (view: 'history' | 'archive') => () => {
    st.setScreen('history');
    st.setHistoryView(view);
    st.setHistoryQuery(query.trim());
    st.closeGlobalSearch();
  };

  for (const job of st.queue) {
    if ([job.title, job.dest, job.presetLabel].some((v) => v.toLowerCase().includes(q))) {
      results.push({ category: 'Queue', icon: job.icon, title: job.title, subtitle: job.dest, go: goQueue });
    }
  }
  for (const h of deriveHistoryRows(st)) {
    if ([h.title, h.dest, h.kind].some((v) => v.toLowerCase().includes(q))) {
      results.push({ category: 'History', icon: 'ph-clock-counter-clockwise', title: h.title, subtitle: h.dest, go: goHistoryView('history') });
    }
  }
  for (const a of deriveArchiveRows(st)) {
    const title = a.title ?? a.id;
    if ([title, a.id, a.dest ?? ''].some((v) => v.toLowerCase().includes(q))) {
      results.push({ category: 'Archive', icon: 'ph-database', title, subtitle: a.dest ?? a.extractor, go: goHistoryView('archive') });
    }
  }
  return results.slice(0, 50); // stays scannable rather than dumping an entire huge archive
}

function formatLastChecked(ts: number | null): string {
  if (ts === null) return 'never';
  return formatWhen(ts);
}

export function deriveWatchedPlaylistRows(st: YtDlpGuiStore) {
  return st.watchedPlaylists
    .slice()
    .sort((a, b) => b.addedAt - a.addedAt)
    .map((w) => ({
      id: w.id,
      title: w.title,
      icon: w.icon,
      dest: w.dest,
      presetLabel: w.presetLabel,
      lastChecked: `Last checked ${formatLastChecked(w.lastCheckedAt)}`,
      checkNow: () => st.checkWatchedPlaylistNow(w.id),
      stopWatching: () => st.removeWatchedPlaylist(w.id),
    }));
}

export function deriveRecents(st: YtDlpGuiStore) {
  const iconFor = (kind: string) => (kind === 'Video' ? 'ph-film-slate' : kind === 'Podcast' ? 'ph-microphone' : kind === 'Playlist' ? 'ph-queue' : 'ph-vinyl-record');
  return st.history.slice(0, 3).map((h) => ({
    title: h.title,
    icon: iconFor(h.kind),
    when: formatWhen(h.when),
    open: () => {
      st.setUrl(h.sourceUrl);
      void st.fetchMeta();
    },
  }));
}

function formatWhen(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return `Today ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// ── Command preview / drawer ────────────────────────────────────────────

export function currentSpec(st: YtDlpGuiStore): DownloadSpec {
  const isPlaylist = st.resolved?.kind === 'playlist';
  const rule = activeRule(st);
  return {
    url: st.url || 'URL',
    isPlaylist: !!isPlaylist,
    presetKey: st.draft.presetKey,
    ruleKey: rule.key,
    tokens: rule.tokens,
    extras: st.draft.extras,
    advanced: st.draft.advanced,
    fileFlags: st.settings.fileFlags,
    libraryRoot: st.settings.libraryRoot,
    playlist: isPlaylist ? st.draft.playlist : undefined,
    videoId: st.resolved?.kind === 'single' ? st.resolved.videoId : undefined,
  };
}

export function deriveCommand(st: YtDlpGuiStore) {
  const built = buildDownloadCommand(currentSpec(st), st.settings.access);
  return {
    built,
    cmdLine: commandLine(built),
    cmdCount: `${built.segments.length - 2} flags`,
    segments: built.segments.map((s) => ({ text: s.text, color: s.kind === 'bin' ? '#e9e9ed' : s.kind === 'url' ? '#b5abfc' : '#d2cefd' })),
    notes: built.notes,
  };
}
