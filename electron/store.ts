// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { userDataFile, defaultLibraryRoot } from './paths';
import { defaultEngineChannels, normalizeEngineChannels } from './engine';
import { defaultFieldState, defaultAdvancedState } from '../shared/fields';
import { ACCESS_FIELDS } from '../shared/fields';
import { builtinRules, builtinPresets, builtinBehaviour, MAX_PARALLEL_SLOTS } from '../shared/defaults';
import type { AdvancedState, AppData, AppSettings, BehaviourFlag, DownloadSpec, LibraryRule, Preset } from '../shared/types';

const DATA_FILE = 'ytdlpgui-data.json';

// Earlier default token sets of the built-in rules. A saved rule that matches one exactly was never
// customized, so loadData swaps in the current default; any other saved rule is kept as is.
const LEGACY_BUILTIN_RULE_TOKENS: Record<string, string[][]> = {
  music: [['Music', '%(artist)s', '%(album)s', '%(track_number)s - %(title)s']],
  video: [['Video', '%(uploader)s', '%(upload_date>%Y)s', '%(title)s']],
  podcast: [
    ['Podcasts', '%(series)s', '%(upload_date)s - %(title)s'],
    ['Podcasts', '%(series,playlist_title|Podcast)s', '%(upload_date)s - %(title)s'],
  ],
};

export function migrateLegacyRuleTokens(rules: LibraryRule[]): LibraryRule[] {
  const current = builtinRules();
  return rules.map((r) => {
    const legacySets = LEGACY_BUILTIN_RULE_TOKENS[r.key];
    const fresh = current.find((c) => c.key === r.key);
    if (!legacySets || !fresh) return r;
    const isUntouchedLegacy = legacySets.some((legacy) => JSON.stringify(legacy) === JSON.stringify(r.tokens));
    return isUntouchedLegacy ? { ...r, tokens: fresh.tokens } : r;
  });
}

// Video-shaped presets must never extract audio or keep the per-stream intermediates (.f###.mp4 etc.);
// saved data may still have either set, so only those two fields are forced off.
const VIDEO_SHAPED_PRESET_KEYS = new Set(['video', 'archive']);

export function migrateLegacyPresetVideoDefaults(presets: Preset[]): Preset[] {
  return presets.map((p) => {
    if (!VIDEO_SHAPED_PRESET_KEYS.has(p.key)) return p;
    const wrongExtract = p.advanced.Audio.extract === true;
    const wrongKeepVideo = p.advanced.Video.keepVideo === true;
    if (!wrongExtract && !wrongKeepVideo) return p;
    return {
      ...p,
      advanced: {
        ...p.advanced,
        Audio: wrongExtract ? { ...p.advanced.Audio, extract: false } : p.advanced.Audio,
        Video: wrongKeepVideo ? { ...p.advanced.Video, keepVideo: false } : p.advanced.Video,
      },
    };
  });
}

/** Fills any missing Advanced tab/field from defaultAdvancedState() so buildDownloadCommand never sees a gap.
 *  Saved data may still keep clipStart/clipEnd/sponsorblock under Files; those move to Segments. */
export function normalizeAdvanced(advanced: unknown): AdvancedState {
  const fresh = defaultAdvancedState();
  const a = (advanced && typeof advanced === 'object' ? advanced : {}) as Partial<AdvancedState> & { Files?: Record<string, unknown> };
  const { clipStart, clipEnd, sponsorblock, ...files } = a.Files ?? {};
  return {
    Video: { ...fresh.Video, ...a.Video },
    Audio: { ...fresh.Audio, ...a.Audio },
    Subs: { ...fresh.Subs, ...a.Subs },
    Network: { ...fresh.Network, ...a.Network },
    Files: { ...fresh.Files, ...files } as AdvancedState['Files'],
    // Values found under Files only fill gaps; a real Segments value always wins.
    Segments: {
      ...fresh.Segments,
      ...(clipStart !== undefined ? { clipStart } : {}),
      ...(clipEnd !== undefined ? { clipEnd } : {}),
      ...(sponsorblock !== undefined ? { sponsorblock } : {}),
      ...a.Segments,
    } as AdvancedState['Segments'],
  };
}

export function normalizePresetAdvanced(presets: Preset[]): Preset[] {
  return presets.map((p) => ({ ...p, advanced: normalizeAdvanced(p.advanced) }));
}

/** Readies a saved queue job / watched playlist spec for start(): advanced state backfilled, "~" expanded.
 *  Entries without a spec object are left for restore() to drop. */
export function normalizeSavedSpecs<T extends { spec?: DownloadSpec }>(entries: T[]): T[] {
  return entries.map((e) =>
    e?.spec && typeof e.spec === 'object'
      ? { ...e, spec: { ...e.spec, advanced: normalizeAdvanced(e.spec.advanced), libraryRoot: expandHome(e.spec.libraryRoot) } }
      : e,
  );
}

/** yt-dlp expands a leading "~" in -o itself, but Node's fs/path calls (archive.txt, preseeding,
 *  Show in folder) take it literally, so library roots are expanded on the way in. */
export function expandHome(p: string): string {
  if (typeof p !== 'string') return p;
  const t = p.trim();
  if (t === '~') return homedir();
  const sep = process.platform === 'win32' ? /^~[\\/]/ : /^~\//;
  return sep.test(t) ? homedir() + t.slice(1) : p;
}

const IMPORT_SHAPE_ERROR = "That file doesn't look like a yt-dlp-gui config export — expected {rules, presets}.";

function nonEmptyString(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

/** Validates a presets/rules export before the renderer sees it: drops keyless entries, fills missing
 *  fields, re-points presets at an existing rule and runs loadData's migrations. */
export function normalizeImportedConfig(
  parsed: unknown,
): { ok: true; rules: LibraryRule[]; presets: Preset[] } | { ok: false; error: string } {
  const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as { rules?: unknown; presets?: unknown };
  if (!Array.isArray(obj.rules) || !Array.isArray(obj.presets)) return { ok: false, error: IMPORT_SHAPE_ERROR };

  const rules: LibraryRule[] = [];
  for (const raw of obj.rules) {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const key = nonEmptyString(r.key);
    if (!key || !Array.isArray(r.tokens) || rules.some((x) => x.key === key)) continue;
    rules.push({
      key,
      label: nonEmptyString(r.label) ?? key,
      icon: nonEmptyString(r.icon) ?? 'ph-folder',
      tokens: r.tokens.filter((t): t is string => typeof t === 'string'),
      removable: typeof r.removable === 'boolean' ? r.removable : true,
    });
  }

  const presets: Preset[] = [];
  for (const raw of obj.presets) {
    const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const key = nonEmptyString(p.key);
    if (!key || presets.some((x) => x.key === key)) continue;
    const extras = p.extras && typeof p.extras === 'object' ? (p.extras as Record<string, unknown>) : {};
    const ruleKey = nonEmptyString(p.ruleKey);
    presets.push({
      key,
      label: nonEmptyString(p.label) ?? key,
      icon: nonEmptyString(p.icon) ?? 'ph-sliders',
      body: typeof p.body === 'string' ? p.body : '',
      ruleKey: ruleKey && rules.some((r) => r.key === ruleKey) ? ruleKey : (rules[0]?.key ?? ''),
      extras: Object.fromEntries(Object.entries(extras).filter(([, v]) => typeof v === 'boolean')) as Record<string, boolean>,
      advanced: normalizeAdvanced(p.advanced),
    });
  }

  if (!rules.length || !presets.length) {
    return { ok: false, error: "That file has no usable presets or library rules in it — nothing was imported." };
  }
  return { ok: true, rules: migrateLegacyRuleTokens(rules), presets: migrateLegacyPresetVideoDefaults(presets) };
}

// Keeps only the flags builtinBehaviour() defines and takes just `on` from saved data;
// label/desc/flag always come from the current defaults. Unknown saved flags are dropped.
export function migrateLegacyBehaviour(behaviour: BehaviourFlag[]): BehaviourFlag[] {
  const fresh = builtinBehaviour();
  return fresh.map((f) => {
    const saved = behaviour.find((b) => b.key === f.key);
    return saved ? { ...f, on: saved.on } : f;
  });
}

function defaultData(): AppData {
  return {
    settings: {
      libraryRoot: defaultLibraryRoot(),
      access: defaultFieldState(ACCESS_FIELDS) as AppData['settings']['access'],
      behaviour: builtinBehaviour(),
      autoUpdate: 'On launch',
      updatePolicy: 'Ask me first',
      fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: true },
      activePreset: 'music',
      parallelSlots: MAX_PARALLEL_SLOTS,
    },
    rules: builtinRules(),
    presets: builtinPresets(),
    history: [],
    archiveMeta: {},
    watchedPlaylists: [],
    queue: [],
    engineChannels: defaultEngineChannels(),
  };
}

// Saved data may still hold 'Daily'/'Weekly'; both mean "check automatically", which is 'On launch'.
export function migrateLegacyAutoUpdate(autoUpdate: unknown): AppSettings['autoUpdate'] {
  if (autoUpdate === 'Daily' || autoUpdate === 'Weekly') return 'On launch';
  if (autoUpdate === 'On launch' || autoUpdate === "Never — I'll do it") return autoUpdate;
  return 'On launch';
}

let cache: AppData | null = null;

async function ensureDir(): Promise<void> {
  await fs.mkdir(path.dirname(userDataFile(DATA_FILE)), { recursive: true });
}

export async function loadData(): Promise<AppData> {
  if (cache) return cache;
  try {
    const raw = await fs.readFile(userDataFile(DATA_FILE), 'utf8');
    const parsed = JSON.parse(raw);
    // Shallow-merge over defaults so settings missing from the saved file get their default.
    const def = defaultData();
    const savedRoot: unknown = parsed.settings?.libraryRoot;
    cache = {
      settings: {
        ...def.settings,
        ...parsed.settings,
        libraryRoot: typeof savedRoot === 'string' && savedRoot.trim() ? expandHome(savedRoot) : def.settings.libraryRoot,
        access: { ...def.settings.access, ...parsed.settings?.access },
        // Deep-merged so a saved fileFlags missing a field falls back to its default.
        fileFlags: { ...def.settings.fileFlags, ...parsed.settings?.fileFlags },
        behaviour: migrateLegacyBehaviour(Array.isArray(parsed.settings?.behaviour) ? parsed.settings.behaviour : def.settings.behaviour),
        autoUpdate: migrateLegacyAutoUpdate(parsed.settings?.autoUpdate),
      },
      rules: Array.isArray(parsed.rules) && parsed.rules.length ? migrateLegacyRuleTokens(parsed.rules) : def.rules,
      presets:
        Array.isArray(parsed.presets) && parsed.presets.length
          ? migrateLegacyPresetVideoDefaults(normalizePresetAdvanced(parsed.presets))
          : def.presets,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      archiveMeta: parsed.archiveMeta && typeof parsed.archiveMeta === 'object' ? parsed.archiveMeta : {},
      watchedPlaylists: Array.isArray(parsed.watchedPlaylists) ? normalizeSavedSpecs(parsed.watchedPlaylists) : [],
      queue: Array.isArray(parsed.queue) ? normalizeSavedSpecs(parsed.queue) : [],
      engineChannels: normalizeEngineChannels(parsed.engineChannels),
    };
  } catch {
    cache = defaultData();
  }
  return cache;
}

// Settings toggles can fire several saves at once; writes are chained so each temp-file rename
// finishes before the next starts and no save is lost.
let writeChain: Promise<void> = Promise.resolve();

async function writeNow(data: AppData): Promise<void> {
  await ensureDir();
  const tmp = userDataFile(DATA_FILE) + '.' + process.pid + '.' + Date.now() + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, userDataFile(DATA_FILE));
}

export function saveData(data: AppData): Promise<void> {
  cache = data;
  const next = writeChain.then(() => writeNow(data));
  // Swallow here so one failed write doesn't wedge the chain for later
  // callers; the rejection still propagates to whoever awaited this call.
  writeChain = next.catch(() => {});
  return next;
}

export async function updateData(mutate: (data: AppData) => void): Promise<AppData> {
  const data = await loadData();
  mutate(data);
  await saveData(data);
  return data;
}
