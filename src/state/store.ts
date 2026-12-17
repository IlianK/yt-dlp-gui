// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { create } from 'zustand';
import { ADV_FIELDS, defaultAdvancedState } from '@shared/fields';
import { builtinRules, builtinPresets, PL_MODES, MAX_PARALLEL_SLOTS } from '@shared/defaults';
import { stripPlaylistParams } from '@shared/url';
import { safeToken } from '@shared/commandBuilder';
import type {
  AdvancedState, AdvTab, ArchiveEntry, ArchiveMeta, AppSettings, BehaviourFlag, DownloadSpec, EngineInfo,
  FileFlagsState, HistoryEntry, LibraryRule, PlaylistMode, PlaylistOptions, Preset, QueueJob, ResolvedMeta, WatchedPlaylist,
} from '@shared/types';
import type { BatchStartMode } from '@shared/ipc';
import { convertedAudioCodec } from './derive';

export type Screen = 'download' | 'queue' | 'library' | 'presets' | 'history' | 'settings';
export type HistoryView = 'history' | 'archive' | 'watching';

// No format index here: the Format radio is derived from advanced.Audio
// (see derive.ts's formatIndexFor), so it can't disagree with the command.
interface JobDraft {
  presetKey: string;
  extras: Record<string, boolean>;
  advanced: AdvancedState;
  playlist: PlaylistOptions;
}

// The Library screen's selected tab (activeRuleKey) is also the rule the pending download uses,
// so "Change rule" just navigates to Library.
function draftFromPreset(preset: Preset): JobDraft {
  return {
    presetKey: preset.key,
    extras: { ...preset.extras },
    advanced: JSON.parse(JSON.stringify(preset.advanced)) as AdvancedState,
    playlist: { mode: 'new', range: '1-20', order: 'Playlist order', folder: 'Use library rule' },
  };
}

// Saved data may still keep clipStart/clipEnd/sponsorblock under Files; dropping keys Files
// doesn't define keeps the next save from writing them back.
const FILES_FIELD_IDS = new Set(ADV_FIELDS.Files.map((f) => f.id));
function withoutStaleFilesKeys(preset: Preset): Preset {
  const files = preset.advanced?.Files;
  if (!files || Object.keys(files).every((k) => FILES_FIELD_IDS.has(k))) return preset;
  const kept = Object.fromEntries(Object.entries(files).filter(([k]) => FILES_FIELD_IDS.has(k)));
  return { ...preset, advanced: { ...preset.advanced, Files: kept } };
}

export interface YtDlpGuiStore {
  ready: boolean;
  loadError: string | null;

  settings: AppSettings;
  rules: LibraryRule[];
  presets: Preset[];
  history: HistoryEntry[];
  queue: QueueJob[];
  watchedPlaylists: WatchedPlaylist[];
  checkWatchedPlaylistNow(id: string): void;
  removeWatchedPlaylist(id: string): void;
  engines: EngineInfo[];
  confText: string;
  confPath: string;

  screen: Screen;
  cmdOpen: boolean;
  /** Set by the global "/" shortcut; DownloadScreen focuses its URL field
   *  and clears it once it's mounted (it may not be yet when the key fires). */
  focusUrlPending: boolean;
  requestUrlFocus(): void;
  clearUrlFocusRequest(): void;

  url: string;
  resolving: boolean;
  resolved: ResolvedMeta | null;
  resolveError: string | null;

  draft: JobDraft;

  advOpen: boolean;
  advTab: AdvTab;
  advSnapshot: AdvancedState | null;
  /** The Files tab also shows the global file-handling toggles, which save
   *  as you flip them — Cancel puts these back too. */
  advFileFlagsSnapshot: FileFlagsState | null;

  importOpen: boolean;
  /** Settings → About → Open-source licenses. */
  licensesOpen: boolean;
  batchText: string;
  batchPresetKey: string;
  batchStart: BatchStartMode;

  activeRuleKey: string;
  addingCat: boolean;
  newCatName: string;
  customBit: string;
  dragIndex: number | null;

  paused: boolean;

  init(): Promise<void>;
  setScreen(s: Screen): void;
  toggleCmd(): void;

  setUrl(u: string): void;
  fetchMeta(): Promise<void>;
  /** The empty state's "Paste a link…" button: first line of the clipboard
   *  into the url field, then fetch it. */
  pasteFromClipboard(): Promise<void>;
  /** Drops the url's playlist/Mix context (list/index/start_radio) and re-fetches. */
  stripUrlPlaylist(): void;
  /** Fetches a dropped link/text, or hands a dropped file's contents to the batch importer. */
  dropOnUrlField(dt: DataTransfer): void;

  pickPreset(key: string): void;
  editPreset(key: string): void;
  duplicatePreset(key: string): void;
  deletePreset(key: string): Promise<void>;
  /** Re-adds any built-in preset that was deleted, with its default settings. */
  restoreBuiltinPresets(): void;
  addingPreset: boolean;
  newPresetName: string;
  newPresetRuleKey: string;
  newPresetBody: string;
  startAddPreset(): void;
  cancelAddPreset(): void;
  setNewPresetName(v: string): void;
  setNewPresetRuleKey(v: string): void;
  setNewPresetBody(v: string): void;
  addPreset(): void;
  renamingPresetKey: string | null;
  renamingValue: string;
  startRenamePreset(key: string): void;
  setRenamingValue(v: string): void;
  commitRenamePreset(): void;
  cancelRenamePreset(): void;
  /** Click-to-edit for a preset's description, like the name. */
  editingBodyKey: string | null;
  editingBodyValue: string;
  startEditBody(key: string): void;
  setEditBodyValue(v: string): void;
  commitEditBody(): void;
  cancelEditBody(): void;
  /** Resets a built-in preset's format/extras/rule to its default, keeping the label.
   *  Only works for a key builtinPresets() defines. */
  resetPresetToDefault(key: string): Promise<void>;
  toggleExtra(key: string): void;
  pickFormat(index: number): void;
  setAdvField(tab: AdvTab, id: string, value: string | boolean): void;
  openAdv(): void;
  cancelAdv(): void;
  /** Closes Advanced keeping its changes for the pending download only; the
   *  preset stays as it was (enqueue starts the next one from the preset). */
  applyAdv(): void;
  saveAdvToPreset(): void;
  setAdvTab(tab: AdvTab): void;

  setPlMode(mode: PlaylistMode): void;
  setPlRange(v: string): void;
  setPlOrder(v: PlaylistOptions['order']): void;
  setPlFolder(v: PlaylistOptions['folder']): void;

  enqueue(): Promise<void>;
  watchPlaylist(): Promise<void>;

  openImport(): void;
  closeImport(): void;
  openLicenses(): void;
  closeLicenses(): void;
  setBatchText(v: string): void;
  setBatchPreset(label: string): void;
  setBatchStart(v: BatchStartMode): void;
  submitImportBatch(): Promise<void>;

  pickRuleTab(key: string): void;
  startAddCategory(): void;
  cancelAddCategory(): void;
  setNewCatName(v: string): void;
  addCategory(): void;
  removeCategory(): Promise<void>;
  /** Deletes a removable rule by key (the "x" on a custom tab). Refuses built-ins and the last rule;
   *  presets using it move to the first remaining rule. */
  removeRule(key: string): Promise<void>;
  addToken(token: string): void;
  removeToken(index: number): void;
  reorderToken(from: number, to: number): void;
  setDragIndex(i: number | null): void;
  setCustomBit(v: string): void;
  addCustomBit(): void;
  setLibraryRoot(v: string): void;
  chooseLibraryFolder(): Promise<void>;
  archiveCount: number | null;
  refreshArchiveCount(): Promise<void>;
  archiveEntries: ArchiveEntry[] | null;
  refreshArchiveEntries(): Promise<void>;
  archiveMeta: Record<string, ArchiveMeta>;
  refreshArchiveMeta(): Promise<void>;
  removeArchiveIds(ids: string[]): Promise<void>;
  clearArchive(): Promise<void>;
  selectedArchiveIds: string[];
  toggleArchiveSelect(id: string): void;
  selectAllArchive(ids: string[]): void;
  clearArchiveSelection(): void;

  setAccessField(id: string, value: string | boolean): void;
  setFileFlag(key: keyof FileFlagsState, value: boolean): void;
  toggleBehaviour(key: string): void;
  setAutoUpdate(v: AppSettings['autoUpdate']): void;
  setUpdatePolicy(v: AppSettings['updatePolicy']): void;
  setParallelSlots(v: number): void;
  checkEngines(): Promise<void>;
  setEngineChannel(key: string, channel: string): Promise<void>;
  updateEngine(key: string): Promise<void>;
  refreshConf(): Promise<void>;
  revealConf(): void;
  editConf(): void;

  toggleQueueJob(id: string): void;
  removeQueueJob(id: string): void;
  reorderQueueJob(id: string, toIndex: number): void;
  clearFinished(): void;
  togglePauseAll(): void;
  revealJob(id: string): Promise<void>;
  revealPath(path: string): Promise<void>;

  downloadAgain(id: string): Promise<void>;
  deleteHistoryEntries(ids: string[]): Promise<void>;
  clearHistory(): Promise<void>;
  selectedHistoryIds: string[];
  toggleHistorySelect(id: string): void;
  selectAllHistory(ids: string[]): void;
  clearHistorySelection(): void;
  historyScope: 'all' | 'session';
  setHistoryScope(v: 'all' | 'session'): void;
  sessionStartedAt: number;
  /** History screen's tab and search text — in the store so a Ctrl+K
   *  result can open the right tab already filtered to it. */
  historyView: HistoryView;
  setHistoryView(v: HistoryView): void;
  historyQuery: string;
  setHistoryQuery(v: string): void;

  copyCommand(text: string): void;
  exportConfig(): Promise<void>;
  importConfig(): Promise<void>;

  actionError: string | null;
  dismissActionError(): void;

  /** In-app, themed replacement for window.confirm; ConfirmDialog calls resolveConfirm with the pick. */
  confirmDialog: { body: string; title?: string; confirmLabel?: string; danger?: boolean } | null;
  confirm(body: string, opts?: { title?: string; confirmLabel?: string; danger?: boolean }): Promise<boolean>;
  resolveConfirm(ok: boolean): void;

  /** Ctrl/Cmd+K — one search box over Queue/History/Archive instead of
   *  having to know which screen something's on first. */
  globalSearchOpen: boolean;
  openGlobalSearch(): void;
  closeGlobalSearch(): void;
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

let confirmResolver: ((ok: boolean) => void) | null = null;

// Bumped by every new probe and every url edit: only the latest probe may
// write its result, so a slow one can't land on a different url.
let probeSeq = 0;

let initStarted = false;

let persistTimer: ReturnType<typeof setTimeout> | null = null;
// libraryRoot as of the last save; archive.txt lives under it, so after a
// change the archive count/list on screen belong to the old root.
let persistedRoot: string | null = null;

function persistNow(get: () => YtDlpGuiStore) {
  persistTimer = null;
  const { settings, rules, presets } = get();
  window.ytdlpgui.saveAll({ settings, rules, presets }).then(
    () => {
      if (persistedRoot !== null && settings.libraryRoot !== persistedRoot) {
        void get().refreshArchiveCount();
        if (get().archiveEntries !== null) void get().refreshArchiveEntries();
      }
      persistedRoot = settings.libraryRoot;
    },
    (e) => useYtDlpGui.setState({ actionError: "Couldn't save your settings: " + errMessage(e) }),
  );
}

function schedulePersist(get: () => YtDlpGuiStore) {
  // After a failed init() memory holds the built-in defaults, not the
  // user's data; saving them would overwrite what's on disk.
  if (get().loadError) return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => persistNow(get), 300);
}

/** Sends a save that's still waiting out its debounce right away. */
function flushPersist(get: () => YtDlpGuiStore) {
  if (!persistTimer) return;
  clearTimeout(persistTimer);
  persistNow(get);
}

export const useYtDlpGui = create<YtDlpGuiStore>((set, get) => ({
  ready: false,
  loadError: null,

  settings: {
    libraryRoot: '~/yt-dlp-gui',
    access: {},
    behaviour: [] as BehaviourFlag[],
    autoUpdate: 'On launch',
    updatePolicy: 'Ask me first',
    fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: true },
    activePreset: 'music',
    parallelSlots: MAX_PARALLEL_SLOTS,
  },
  rules: builtinRules(),
  presets: builtinPresets(),
  history: [],
  queue: [],
  watchedPlaylists: [],
  checkWatchedPlaylistNow: (id) => void window.ytdlpgui.checkWatchedPlaylistNow(id),
  removeWatchedPlaylist: (id) => void window.ytdlpgui.removeWatchedPlaylist(id),
  engines: [],
  confText: '',
  confPath: '',

  screen: 'download',
  cmdOpen: true,
  focusUrlPending: false,
  requestUrlFocus: () => set({ focusUrlPending: true }),
  clearUrlFocusRequest: () => set({ focusUrlPending: false }),

  url: '',
  resolving: false,
  resolved: null,
  resolveError: null,

  draft: draftFromPreset(builtinPresets()[0]),

  advOpen: false,
  advTab: 'Audio',
  advSnapshot: null,
  advFileFlagsSnapshot: null,

  importOpen: false,
  licensesOpen: false,
  batchText: '',
  batchPresetKey: 'music',
  batchStart: 'Right away',

  activeRuleKey: 'music',
  addingPreset: false,
  newPresetName: '',
  newPresetRuleKey: 'music',
  newPresetBody: '',
  renamingPresetKey: null,
  renamingValue: '',
  editingBodyKey: null,
  editingBodyValue: '',
  addingCat: false,
  newCatName: '',
  customBit: '',
  dragIndex: null,

  paused: false,
  actionError: null,
  confirmDialog: null,

  async init() {
    // StrictMode runs the mount effect twice in dev; a second init would
    // register every push listener twice.
    if (initStarted) return;
    initStarted = true;
    try {
      const [data, queue, engines] = await Promise.all([
        window.ytdlpgui.getAppData(),
        window.ytdlpgui.getQueue(),
        window.ytdlpgui.getEngines(),
      ]);
      const presets = data.presets.map(withoutStaleFilesKeys);
      const preset = presets.find((p) => p.key === data.settings.activePreset) ?? presets[0];
      persistedRoot = data.settings.libraryRoot;
      set({
        ready: true,
        settings: data.settings,
        rules: data.rules,
        presets,
        history: data.history,
        archiveMeta: data.archiveMeta,
        watchedPlaylists: data.watchedPlaylists,
        queue,
        engines,
        draft: draftFromPreset(preset),
        activeRuleKey: preset.ruleKey,
        batchPresetKey: preset.key,
      });
      window.ytdlpgui.onQueueUpdate((jobs) => set({ queue: jobs }));
      window.ytdlpgui.onHistoryUpdate((history) => set({ history }));
      window.ytdlpgui.onArchiveCountUpdate((count) => {
        set({ archiveCount: count });
        // Keep an already-loaded archive list (History → Archive, Ctrl+K) in step with the count.
        if (get().archiveEntries !== null) void get().refreshArchiveEntries();
      });
      window.ytdlpgui.onArchiveMetaUpdate((meta) => set({ archiveMeta: meta }));
      window.ytdlpgui.onWatchedPlaylistsUpdate((wp) => set({ watchedPlaylists: wp }));
      // A change made in the last 300ms before the window closes would
      // otherwise never be sent.
      window.addEventListener('beforeunload', () => flushPersist(get));
      void get().refreshConf();
      void get().refreshArchiveCount();
      void get().refreshArchiveMeta();
      // The automatic update check. "Ask me first" only flags the engine as "update available";
      // any other policy applies the update right away.
      if (data.settings.autoUpdate === 'On launch' && data.settings.updatePolicy !== 'Ask me first') {
        const ytdlp = engines.find((e) => e.key === 'ytdlp');
        if (ytdlp?.state === 'outdated') void get().updateEngine('ytdlp');
      }
    } catch (e) {
      set({ ready: true, loadError: e instanceof Error ? e.message : String(e) });
    }
  },

  setScreen: (s) => set({ screen: s }),
  toggleCmd: () => set((st) => ({ cmdOpen: !st.cmdOpen })),

  setUrl: (u) => {
    // Editing the field abandons any probe still running for the old text.
    probeSeq++;
    set({ url: u, resolving: false, resolved: null, resolveError: null });
  },

  async fetchMeta() {
    const url = get().url.trim();
    if (!url) return;
    const seq = ++probeSeq;
    set({ resolving: true, resolveError: null });
    try {
      const res = await window.ytdlpgui.probeUrl(url, get().draft.advanced.Network);
      if (seq !== probeSeq) return;
      if (!res.ok) {
        set({ resolving: false, resolved: null, resolveError: res.error });
        return;
      }
      set({ resolving: false, resolved: res.meta, resolveError: null });
    } catch (e) {
      if (seq !== probeSeq) return;
      set({ resolving: false, resolved: null, resolveError: 'yt-dlp-gui hit an unexpected error talking to yt-dlp: ' + errMessage(e) });
    }
  },

  async pasteFromClipboard() {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch (e) {
      set({ actionError: "Couldn't read the clipboard: " + errMessage(e) });
      return;
    }
    const first = text.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
    if (!first) {
      set({ actionError: 'The clipboard is empty — copy a link to a video, playlist or channel first.' });
      return;
    }
    get().setUrl(first);
    await get().fetchMeta();
  },

  stripUrlPlaylist() {
    const stripped = stripPlaylistParams(get().url);
    set({ url: stripped, resolved: null, resolveError: null });
    void get().fetchMeta();
  },

  dropOnUrlField(dt) {
    const file = dt.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = () => {
        set({ batchText: String(reader.result || ''), importOpen: true });
      };
      reader.readAsText(file);
      return;
    }
    const text = (dt.getData('text/uri-list') || dt.getData('text/plain')).trim();
    if (!text) return;
    // A dragged link can arrive as more than one line (e.g. multiple
    // selected bookmarks) — only the single-url field cares about the first.
    set({ url: text.split('\n')[0].trim(), resolved: null, resolveError: null });
    void get().fetchMeta();
  },

  pickPreset(key) {
    const preset = get().presets.find((p) => p.key === key);
    if (!preset) return;
    set((st) => ({ draft: draftFromPreset(preset), activeRuleKey: preset.ruleKey, settings: { ...st.settings, activePreset: key } }));
    schedulePersist(get);
  },

  editPreset(key) {
    get().pickPreset(key);
    get().openAdv();
  },
  duplicatePreset(key) {
    const st = get();
    const source = st.presets.find((p) => p.key === key);
    if (!source) return;
    const copy: Preset = {
      ...source,
      key: 'preset_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      label: source.label + ' copy',
      extras: { ...source.extras },
      advanced: JSON.parse(JSON.stringify(source.advanced)),
    };
    const idx = st.presets.findIndex((p) => p.key === key);
    const presets = st.presets.slice();
    presets.splice(idx + 1, 0, copy);
    set({ presets });
    schedulePersist(get);
    get().startRenamePreset(copy.key);
  },

  startRenamePreset(key) {
    const preset = get().presets.find((p) => p.key === key);
    if (!preset) return;
    set({ renamingPresetKey: key, renamingValue: preset.label });
  },
  setRenamingValue: (v) => set({ renamingValue: v }),
  commitRenamePreset() {
    const st = get();
    const key = st.renamingPresetKey;
    const name = st.renamingValue.trim();
    if (!key || !name) {
      set({ renamingPresetKey: null, renamingValue: '' });
      return;
    }
    set({
      presets: st.presets.map((p) => (p.key === key ? { ...p, label: name } : p)),
      renamingPresetKey: null,
      renamingValue: '',
    });
    schedulePersist(get);
  },
  cancelRenamePreset: () => set({ renamingPresetKey: null, renamingValue: '' }),
  startEditBody(key) {
    const preset = get().presets.find((p) => p.key === key);
    if (!preset) return;
    set({ editingBodyKey: key, editingBodyValue: preset.body });
  },
  setEditBodyValue: (v) => set({ editingBodyValue: v }),
  commitEditBody() {
    const st = get();
    const key = st.editingBodyKey;
    const body = st.editingBodyValue.trim();
    if (!key || !body) {
      set({ editingBodyKey: null, editingBodyValue: '' });
      return;
    }
    set({
      presets: st.presets.map((p) => (p.key === key ? { ...p, body } : p)),
      editingBodyKey: null,
      editingBodyValue: '',
    });
    schedulePersist(get);
  },
  cancelEditBody: () => set({ editingBodyKey: null, editingBodyValue: '' }),
  async resetPresetToDefault(key) {
    const def = builtinPresets().find((p) => p.key === key);
    if (!def) return;
    const ok = await get().confirm(
      `Reset "${def.label}" back to yt-dlp-gui's own default? This replaces its format/extras/library rule — a custom name you've given it is kept.`,
      { confirmLabel: 'Reset' },
    );
    if (!ok) return;
    set((st) => {
      const presets = st.presets.map((p) =>
        p.key === key
          ? { ...p, ruleKey: def.ruleKey, body: def.body, icon: def.icon, extras: { ...def.extras }, advanced: JSON.parse(JSON.stringify(def.advanced)) }
          : p,
      );
      const reset = presets.find((p) => p.key === key);
      // The active preset's draft was copied at pick time; without this the
      // next download would still use the drifted settings.
      if (reset && st.draft.presetKey === key) return { presets, draft: draftFromPreset(reset), activeRuleKey: reset.ruleKey };
      return { presets };
    });
    schedulePersist(get);
  },
  async deletePreset(key) {
    const target = get().presets.find((p) => p.key === key);
    if (!target) return;
    if (get().presets.length <= 1) {
      set({ actionError: 'At least one preset has to stick around.' });
      return;
    }
    const builtin = builtinPresets().some((p) => p.key === key);
    const ok = await get().confirm(
      builtin
        ? `Delete the "${target.label}" preset? It's one of yt-dlp-gui's built-in presets — "Restore built-in presets" on this screen brings it back with its default settings.`
        : `Delete the "${target.label}" preset and its Advanced settings? This can't be undone.`,
      { confirmLabel: 'Delete', danger: true },
    );
    if (!ok) return;
    const st = get();
    const presets = st.presets.filter((p) => p.key !== key);
    if (!presets.length || presets.length === st.presets.length) return;
    const patch: Partial<YtDlpGuiStore> = { presets };
    if (st.settings.activePreset === key || st.draft.presetKey === key) {
      const next = presets[0];
      patch.draft = draftFromPreset(next);
      patch.activeRuleKey = next.ruleKey;
      patch.settings = { ...st.settings, activePreset: next.key };
    }
    set(patch);
    schedulePersist(get);
  },
  restoreBuiltinPresets() {
    const have = new Set(get().presets.map((p) => p.key));
    const missing = builtinPresets().filter((p) => !have.has(p.key));
    if (!missing.length) return;
    set((st) => ({ presets: [...st.presets, ...missing] }));
    schedulePersist(get);
  },

  startAddPreset: () => set((st) => ({ addingPreset: true, newPresetName: '', newPresetRuleKey: st.rules[0]?.key ?? 'music', newPresetBody: '' })),
  cancelAddPreset: () => set({ addingPreset: false, newPresetName: '', newPresetBody: '' }),
  setNewPresetName: (v) => set({ newPresetName: v }),
  setNewPresetRuleKey: (v) => set({ newPresetRuleKey: v }),
  setNewPresetBody: (v) => set({ newPresetBody: v }),
  addPreset() {
    const st = get();
    const name = st.newPresetName.trim();
    if (!name) return;
    const ruleKey = st.rules.find((r) => r.key === st.newPresetRuleKey)?.key ?? st.rules[0]?.key ?? 'video';
    const key = 'preset_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const preset: Preset = {
      key, label: name, icon: 'ph-star', ruleKey,
      body: st.newPresetBody.trim() || 'Custom preset — open Advanced to configure it, or Save to preset once it looks right.',
      extras: { cover: false, tags: false, chapters: false, lyrics: false, dupe: true, m3u: false, sponsor: false, sub: false },
      advanced: defaultAdvancedState(),
    };
    set((s) => ({
      presets: [...s.presets, preset],
      addingPreset: false,
      newPresetName: '',
      newPresetBody: '',
      draft: draftFromPreset(preset),
      activeRuleKey: ruleKey,
      settings: { ...s.settings, activePreset: key },
    }));
    schedulePersist(get);
    get().openAdv();
  },

  toggleExtra(key) {
    set((st) => ({ draft: { ...st.draft, extras: { ...st.draft.extras, [key]: !st.draft.extras[key] } } }));
  },

  pickFormat(index) {
    set((st) => {
      const advanced = JSON.parse(JSON.stringify(st.draft.advanced)) as AdvancedState;
      if (index === 0) Object.assign(advanced.Audio, { extract: true, audioCodec: 'Keep source' });
      // Keeps a codec that already converts (e.g. Podcast's m4a) rather
      // than forcing opus; only "Keep source" needs a codec picked.
      if (index === 1) Object.assign(advanced.Audio, { extract: true, audioCodec: convertedAudioCodec(advanced) });
      if (index === 2) Object.assign(advanced.Audio, { extract: false });
      return { draft: { ...st.draft, advanced } };
    });
  },

  setAdvField(tab, id, value) {
    set((st) => ({
      draft: { ...st.draft, advanced: { ...st.draft.advanced, [tab]: { ...st.draft.advanced[tab], [id]: value } } },
    }));
  },
  openAdv: () =>
    set((st) => ({
      advOpen: true,
      advSnapshot: JSON.parse(JSON.stringify(st.draft.advanced)),
      advFileFlagsSnapshot: { ...st.settings.fileFlags },
    })),
  cancelAdv() {
    const st = get();
    const flags = st.advFileFlagsSnapshot;
    const flagsChanged = !!flags && (Object.keys(flags) as (keyof FileFlagsState)[]).some((k) => flags[k] !== st.settings.fileFlags[k]);
    set({
      advOpen: false,
      draft: st.advSnapshot ? { ...st.draft, advanced: st.advSnapshot } : st.draft,
      settings: flagsChanged && flags ? { ...st.settings, fileFlags: flags } : st.settings,
      advSnapshot: null,
      advFileFlagsSnapshot: null,
    });
    if (flagsChanged) schedulePersist(get);
  },
  applyAdv: () => set({ advOpen: false, advSnapshot: null, advFileFlagsSnapshot: null }),
  saveAdvToPreset() {
    const st = get();
    const advanced = JSON.parse(JSON.stringify(st.draft.advanced)) as AdvancedState;
    set({
      advOpen: false,
      advSnapshot: null,
      advFileFlagsSnapshot: null,
      presets: st.presets.map((p) => (p.key === st.draft.presetKey ? { ...p, advanced, extras: { ...st.draft.extras } } : p)),
    });
    schedulePersist(get);
  },
  setAdvTab: (tab) => set({ advTab: tab }),

  setPlMode: (mode) => set((st) => ({ draft: { ...st.draft, playlist: { ...st.draft.playlist, mode } } })),
  // --playlist-items is only sent in 'range' mode, so typing a range means picking it.
  setPlRange: (v) => set((st) => ({ draft: { ...st.draft, playlist: { ...st.draft.playlist, range: v, mode: 'range' } } })),
  setPlOrder: (v) => set((st) => ({ draft: { ...st.draft, playlist: { ...st.draft.playlist, order: v } } })),
  setPlFolder: (v) => set((st) => ({ draft: { ...st.draft, playlist: { ...st.draft.playlist, folder: v } } })),

  async enqueue() {
    const st = get();
    const resolved = st.resolved;
    if (!resolved) return;
    if (resolved.kind === 'single' && resolved.alreadyInArchive && st.settings.fileFlags.archive) {
      const proceed = await get().confirm(
        `"${resolved.title}" is already in your download archive, so with "remember what I already have" on, yt-dlp will skip it rather than download it again.\n\nAdd it to the queue anyway?`,
        { confirmLabel: 'Queue it anyway' },
      );
      if (!proceed) return;
    }
    const preset = st.presets.find((p) => p.key === st.draft.presetKey) ?? st.presets[0];
    const rule = st.rules.find((r) => r.key === st.activeRuleKey) ?? st.rules[0];
    const isPlaylist = resolved.kind === 'playlist';
    const spec: DownloadSpec = {
      // The url that was actually probed, so the queued link always matches
      // the title/playlist flags below even if the field was edited since.
      url: resolved.url,
      isPlaylist,
      presetKey: st.draft.presetKey,
      ruleKey: rule.key,
      tokens: rule.tokens,
      extras: st.draft.extras,
      advanced: st.draft.advanced,
      fileFlags: st.settings.fileFlags,
      libraryRoot: st.settings.libraryRoot,
      playlist: isPlaylist ? st.draft.playlist : undefined,
      videoId: resolved.kind === 'single' ? resolved.videoId : undefined,
    };
    const icon = resolved.kind === 'playlist' ? 'ph-queue' : preset.icon;
    try {
      await window.ytdlpgui.startDownload({ spec, title: resolved.title, icon, presetLabel: preset.label });
      // Chips, format, Advanced → Apply and "Change rule" are choices for
      // this download only; the next one starts from the preset again.
      set({ screen: 'queue', url: '', resolved: null, resolveError: null, draft: draftFromPreset(preset), activeRuleKey: preset.ruleKey });
    } catch (e) {
      set({ actionError: "Couldn't add that to the queue: " + errMessage(e) });
    }
  },

  async watchPlaylist() {
    get().setPlMode('watch');
    await get().enqueue();
  },

  openImport: () => set({ importOpen: true }),
  closeImport: () => set({ importOpen: false }),
  openLicenses: () => set({ licensesOpen: true }),
  closeLicenses: () => set({ licensesOpen: false }),
  setBatchText: (v) => set({ batchText: v }),
  setBatchPreset: (label) => {
    const preset = get().presets.find((p) => p.label === label);
    if (preset) set({ batchPresetKey: preset.key });
  },
  setBatchStart: (v) => set({ batchStart: v }),

  async submitImportBatch() {
    const st = get();
    const urls = st.batchText.split('\n').map((l) => l.trim()).filter((l) => l && l[0] !== '#');
    if (!urls.length) return;
    const preset = st.presets.find((p) => p.key === st.batchPresetKey) ?? st.presets[0];
    const rule = st.rules.find((r) => r.key === preset.ruleKey) ?? st.rules[0];
    try {
      await window.ytdlpgui.importBatch({
        urls,
        presetKey: preset.key,
        presetLabel: preset.label,
        presetIcon: preset.icon,
        ruleKey: rule.key,
        tokens: rule.tokens,
        libraryRoot: st.settings.libraryRoot,
        startMode: st.batchStart,
        extras: preset.extras,
        advanced: preset.advanced,
        fileFlags: st.settings.fileFlags,
      });
      set({ importOpen: false, screen: 'queue', batchText: '' });
    } catch (e) {
      set({ actionError: "Couldn't import that list: " + errMessage(e) });
    }
  },

  pickRuleTab(key) {
    set({ activeRuleKey: key });
  },
  startAddCategory: () => set({ addingCat: true, newCatName: '' }),
  cancelAddCategory: () => set({ addingCat: false, newCatName: '' }),
  setNewCatName: (v) => set({ newCatName: v }),
  addCategory() {
    const name = get().newCatName.trim();
    if (!name) return;
    const key = 'cat_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + Date.now().toString(36);
    const rule: LibraryRule = { key, label: name, icon: 'ph-folder', tokens: [name, '%(uploader)s', '%(title)s [%(id)s]'], removable: true };
    set((st) => ({ rules: [...st.rules, rule], activeRuleKey: key, addingCat: false, newCatName: '' }));
    schedulePersist(get);
  },
  removeCategory() {
    return get().removeRule(get().activeRuleKey);
  },
  async removeRule(key) {
    const st = get();
    const rule = st.rules.find((r) => r.key === key);
    if (!rule || !rule.removable) return;
    if (st.rules.length <= 1) {
      set({ actionError: 'At least one library rule has to stick around.' });
      return;
    }
    const remaining = st.rules.filter((r) => r.key !== key);
    const fallback = remaining[0];
    const affected = st.presets.filter((p) => p.ruleKey === key);
    const msg = affected.length
      ? `Delete "${rule.label}"? ${affected.length} preset${affected.length === 1 ? '' : 's'} (${affected.map((p) => p.label).join(', ')}) use${affected.length === 1 ? 's' : ''} it and will switch to "${fallback.label}" instead.`
      : `Delete "${rule.label}"?`;
    const ok = await get().confirm(msg, { confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    const presets = affected.length ? st.presets.map((p) => (p.ruleKey === key ? { ...p, ruleKey: fallback.key } : p)) : st.presets;
    const patch: Partial<YtDlpGuiStore> = { rules: remaining, presets };
    if (st.activeRuleKey === key) patch.activeRuleKey = fallback.key;
    set(patch);
    schedulePersist(get);
  },
  addToken(raw) {
    // Kept inside the library folder: "../x" or "/abs/path" lose the parts that would leave it.
    const token = safeToken(raw);
    if (!token) return;
    const st = get();
    const rules = st.rules.map((r) => (r.key === st.activeRuleKey ? { ...r, tokens: [...r.tokens, token] } : r));
    set({ rules });
    schedulePersist(get);
  },
  removeToken(index) {
    const st = get();
    const rules = st.rules.map((r) => (r.key === st.activeRuleKey ? { ...r, tokens: r.tokens.filter((_, i) => i !== index) } : r));
    set({ rules });
    schedulePersist(get);
  },
  reorderToken(from, to) {
    if (from === to) return;
    const st = get();
    const rules = st.rules.map((r) => {
      if (r.key !== st.activeRuleKey) return r;
      const tokens = r.tokens.slice();
      const [moved] = tokens.splice(from, 1);
      tokens.splice(to, 0, moved);
      return { ...r, tokens };
    });
    set({ rules, dragIndex: null });
    schedulePersist(get);
  },
  setDragIndex: (i) => set({ dragIndex: i }),
  setCustomBit: (v) => set({ customBit: v }),
  addCustomBit() {
    const bit = get().customBit.trim();
    // Nothing left once cleaned (just ".." or "/"): leave the text in the field rather than drop it silently.
    if (!safeToken(bit)) return;
    get().addToken(bit);
    set({ customBit: '' });
  },
  setLibraryRoot(v) {
    set((st) => ({ settings: { ...st.settings, libraryRoot: v } }));
    schedulePersist(get);
  },
  async chooseLibraryFolder() {
    const chosen = await window.ytdlpgui.chooseFolder(get().settings.libraryRoot);
    if (chosen) get().setLibraryRoot(chosen);
  },

  archiveCount: null,
  async refreshArchiveCount() {
    try {
      set({ archiveCount: await window.ytdlpgui.getArchiveCount() });
    } catch {
      // non-critical; leave whatever was there
    }
  },
  archiveEntries: null,
  async refreshArchiveEntries() {
    try {
      set({ archiveEntries: await window.ytdlpgui.listArchiveEntries() });
    } catch (e) {
      set({ actionError: "Couldn't read the archive: " + errMessage(e) });
    }
  },
  archiveMeta: {},
  async refreshArchiveMeta() {
    try {
      set({ archiveMeta: await window.ytdlpgui.getArchiveMeta() });
    } catch {
      // non-critical; leave whatever was there
    }
  },
  async removeArchiveIds(ids) {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const prevEntries = get().archiveEntries;
    const prevCount = get().archiveCount;
    const prevMeta = get().archiveMeta;
    set((st) => ({
      archiveEntries: st.archiveEntries ? st.archiveEntries.filter((e) => !idSet.has(e.id)) : null,
      archiveCount: st.archiveCount === null ? null : Math.max(0, st.archiveCount - ids.length),
      selectedArchiveIds: st.selectedArchiveIds.filter((id) => !idSet.has(id)),
      archiveMeta: Object.fromEntries(Object.entries(st.archiveMeta).filter(([id]) => !idSet.has(id))),
    }));
    try {
      await window.ytdlpgui.removeArchiveIds(ids);
    } catch (e) {
      set({ archiveEntries: prevEntries, archiveCount: prevCount, archiveMeta: prevMeta, actionError: "Couldn't remove that from the archive: " + errMessage(e) });
    }
  },
  async clearArchive() {
    const prevEntries = get().archiveEntries;
    const prevCount = get().archiveCount;
    const prevMeta = get().archiveMeta;
    set({ archiveCount: 0, archiveEntries: [], selectedArchiveIds: [], archiveMeta: {} });
    try {
      await window.ytdlpgui.clearArchive();
    } catch (e) {
      set({ archiveCount: prevCount, archiveEntries: prevEntries, archiveMeta: prevMeta, actionError: "Couldn't clear the archive: " + errMessage(e) });
    }
  },
  selectedArchiveIds: [],
  toggleArchiveSelect: (id) =>
    set((st) => ({
      selectedArchiveIds: st.selectedArchiveIds.includes(id) ? st.selectedArchiveIds.filter((x) => x !== id) : [...st.selectedArchiveIds, id],
    })),
  selectAllArchive: (ids) => set({ selectedArchiveIds: ids }),
  clearArchiveSelection: () => set({ selectedArchiveIds: [] }),

  setAccessField(id, value) {
    set((st) => ({ settings: { ...st.settings, access: { ...st.settings.access, [id]: value } } }));
    schedulePersist(get);
  },
  setFileFlag(key, value) {
    set((st) => ({ settings: { ...st.settings, fileFlags: { ...st.settings.fileFlags, [key]: value } } }));
    schedulePersist(get);
  },
  toggleBehaviour(key) {
    set((st) => ({
      settings: {
        ...st.settings,
        behaviour: st.settings.behaviour.map((b) => (b.key === key ? { ...b, on: !b.on } : b)),
      },
    }));
    schedulePersist(get);
  },
  setAutoUpdate(v) {
    set((st) => ({ settings: { ...st.settings, autoUpdate: v } }));
    schedulePersist(get);
  },
  setUpdatePolicy(v) {
    set((st) => ({ settings: { ...st.settings, updatePolicy: v } }));
    schedulePersist(get);
  },
  setParallelSlots(v) {
    set((st) => ({ settings: { ...st.settings, parallelSlots: v } }));
    schedulePersist(get);
  },
  async checkEngines() {
    set({ engines: await window.ytdlpgui.checkEngines() });
  },
  async setEngineChannel(key, channel) {
    set({ engines: await window.ytdlpgui.setEngineChannel(key, channel) });
  },
  async updateEngine(key) {
    set((st) => ({ engines: st.engines.map((e) => (e.key === key ? { ...e, state: 'updating' } : e)) }));
    const res = await window.ytdlpgui.updateEngine(key);
    set({ engines: res.engines });
    if (res.error) set({ actionError: "Couldn't update yt-dlp: " + res.error });
  },
  async refreshConf() {
    const { path, text } = await window.ytdlpgui.readConf();
    set({ confPath: path, confText: text });
  },
  revealConf: () => void window.ytdlpgui.revealConf(),
  editConf: () => void window.ytdlpgui.editConf(),

  toggleQueueJob: (id) => void window.ytdlpgui.toggleJob(id),
  removeQueueJob: (id) => void window.ytdlpgui.removeJob(id),
  reorderQueueJob: (id, toIndex) => void window.ytdlpgui.reorderQueueJob(id, toIndex),
  clearFinished: () => void window.ytdlpgui.clearFinished(),
  togglePauseAll() {
    const next = !get().paused;
    set({ paused: next });
    void (next ? window.ytdlpgui.pauseAll() : window.ytdlpgui.resumeAll());
  },
  async revealJob(id) {
    try {
      const opened = await window.ytdlpgui.revealJob(id);
      if (!opened) set({ actionError: "Couldn't open a file manager for that folder — it may not exist yet, or yt-dlp-gui couldn't find one on this system." });
    } catch (e) {
      set({ actionError: "Couldn't open that folder: " + errMessage(e) });
    }
  },
  async revealPath(path) {
    try {
      const opened = await window.ytdlpgui.revealPath(path);
      if (!opened) set({ actionError: "Couldn't open a file manager for that folder — it may not exist yet, or yt-dlp-gui couldn't find one on this system." });
    } catch (e) {
      set({ actionError: "Couldn't open that folder: " + errMessage(e) });
    }
  },

  async downloadAgain(id) {
    try {
      await window.ytdlpgui.downloadAgain(id);
      set({ screen: 'queue' });
    } catch (e) {
      set({ actionError: "Couldn't start that download again: " + errMessage(e) });
    }
  },

  async deleteHistoryEntries(ids) {
    const idSet = new Set(ids);
    const previous = get().history;
    set((st) => ({ history: st.history.filter((h) => !idSet.has(h.id)), selectedHistoryIds: st.selectedHistoryIds.filter((id) => !idSet.has(id)) }));
    try {
      await window.ytdlpgui.deleteHistoryEntries(ids);
    } catch (e) {
      set({ history: previous, actionError: "Couldn't delete that from history: " + errMessage(e) });
    }
  },
  historyScope: 'all',
  setHistoryScope: (v) => set({ historyScope: v }),
  sessionStartedAt: Date.now(),
  historyView: 'history',
  setHistoryView: (v) => set({ historyView: v }),
  historyQuery: '',
  setHistoryQuery: (v) => set({ historyQuery: v }),

  selectedHistoryIds: [],
  toggleHistorySelect: (id) =>
    set((st) => ({
      selectedHistoryIds: st.selectedHistoryIds.includes(id) ? st.selectedHistoryIds.filter((x) => x !== id) : [...st.selectedHistoryIds, id],
    })),
  selectAllHistory: (ids) => set({ selectedHistoryIds: ids }),
  clearHistorySelection: () => set({ selectedHistoryIds: [] }),
  async clearHistory() {
    const previous = get().history;
    set({ history: [] });
    try {
      await window.ytdlpgui.clearHistory();
    } catch (e) {
      set({ history: previous, actionError: "Couldn't clear history: " + errMessage(e) });
    }
  },

  copyCommand: (text) => void window.ytdlpgui.copyText(text),
  async exportConfig() {
    try {
      await window.ytdlpgui.exportPresetsAndRules();
    } catch (e) {
      set({ actionError: "Couldn't export presets & library rules: " + errMessage(e) });
    }
  },
  async importConfig() {
    try {
      const res = await window.ytdlpgui.importPresetsAndRules();
      if (!res.ok) {
        if (res.error) set({ actionError: res.error });
        return; // no error set = the user just canceled the picker
      }
      const ok = await get().confirm(
        `Import ${res.presets.length} preset${res.presets.length === 1 ? '' : 's'} and ${res.rules.length} library rule${res.rules.length === 1 ? '' : 's'}? This replaces everything currently in Presets and Library rules on this machine.`,
        { confirmLabel: 'Import', danger: true },
      );
      if (!ok) return;
      const presets = res.presets.map(withoutStaleFilesKeys);
      const preset = presets.find((p) => p.key === get().settings.activePreset) ?? presets[0];
      set((st) => ({
        rules: res.rules,
        presets,
        draft: preset ? draftFromPreset(preset) : st.draft,
        activeRuleKey: preset?.ruleKey ?? st.activeRuleKey,
        settings: preset ? { ...st.settings, activePreset: preset.key } : st.settings,
      }));
      schedulePersist(get);
    } catch (e) {
      set({ actionError: "Couldn't import presets & library rules: " + errMessage(e) });
    }
  },

  dismissActionError: () => set({ actionError: null }),

  confirm: (body, opts) =>
    new Promise<boolean>((resolve) => {
      // Only one confirm is open at a time, so any stale resolver is abandoned, not stacked.
      confirmResolver = resolve;
      set({ confirmDialog: { body, ...opts } });
    }),
  resolveConfirm: (ok) => {
    confirmResolver?.(ok);
    confirmResolver = null;
    set({ confirmDialog: null });
  },

  globalSearchOpen: false,
  openGlobalSearch() {
    set({ globalSearchOpen: true });
    // Archive entries are otherwise only fetched when the History screen mounts.
    if (get().archiveEntries === null) void get().refreshArchiveEntries();
  },
  closeGlobalSearch: () => set({ globalSearchOpen: false }),
}));

export { PL_MODES };
export { isPlaylistUrl } from '@shared/url';
