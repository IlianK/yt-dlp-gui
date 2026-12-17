// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// loadData reads ytdlpgui-data.json from Electron's userData folder — point
// it at a scratch directory instead.
const { dataDir } = vi.hoisted(() => ({ dataDir: { path: '' } }));
vi.mock('../electron/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../electron/paths')>()),
  userDataFile: (name: string) => `${dataDir.path}/${name}`,
}));

import {
  migrateLegacyRuleTokens, migrateLegacyPresetVideoDefaults, normalizePresetAdvanced, migrateLegacyBehaviour, migrateLegacyAutoUpdate,
  expandHome, normalizeImportedConfig, loadData,
} from '../electron/store';
import { builtinRules, builtinPresets, builtinBehaviour } from '@shared/defaults';
import { defaultAdvancedState } from '@shared/fields';
import { buildDownloadCommand } from '@shared/commandBuilder';

describe('migrateLegacyRuleTokens', () => {
  it('upgrades an untouched older Music rule to the current fallback-field tokens, so an existing install avoids "NA - Title" names', () => {
    const saved = [{ key: 'music', label: 'Music', icon: 'ph-vinyl-record', removable: false, tokens: ['Music', '%(artist)s', '%(album)s', '%(track_number)s - %(title)s'] }];
    const migrated = migrateLegacyRuleTokens(saved);
    expect(migrated[0].tokens).toEqual(builtinRules().find((r) => r.key === 'music')!.tokens);
  });

  it('upgrades an untouched older Podcasts rule the same way', () => {
    const saved = [{ key: 'podcast', label: 'Podcasts', icon: 'ph-microphone', removable: false, tokens: ['Podcasts', '%(series)s', '%(upload_date)s - %(title)s'] }];
    const migrated = migrateLegacyRuleTokens(saved);
    expect(migrated[0].tokens).toEqual(builtinRules().find((r) => r.key === 'podcast')!.tokens);
  });

  it('never touches a rule the user actually customized, even if it also starts with %(artist)s', () => {
    const saved = [{ key: 'music', label: 'Music', icon: 'ph-vinyl-record', removable: false, tokens: ['Music', '%(artist)s', '%(genre)s', '%(title)s'] }];
    const migrated = migrateLegacyRuleTokens(saved);
    expect(migrated[0].tokens).toEqual(['Music', '%(artist)s', '%(genre)s', '%(title)s']);
  });

  it('leaves an already-current rule and a custom user rule alone', () => {
    const current = builtinRules().find((r) => r.key === 'video')!;
    const custom = { key: 'cat_x', label: 'Custom', icon: 'ph-folder', removable: true, tokens: ['Custom', '%(title)s'] };
    const migrated = migrateLegacyRuleTokens([current, custom]);
    expect(migrated).toEqual([current, custom]);
  });
});

describe('migrateLegacyPresetVideoDefaults', () => {
  it('turns off audio extraction on a "Video 1080p"-shaped preset stuck extracting audio-only, which makes it download .opus', () => {
    const video = builtinPresets().find((p) => p.key === 'video')!;
    const stuck = { ...video, advanced: { ...video.advanced, Audio: { ...video.advanced.Audio, extract: true } } };
    const migrated = migrateLegacyPresetVideoDefaults([stuck]);
    expect(migrated[0].advanced.Audio.extract).toBe(false);
    // nothing else about the preset was touched
    expect(migrated[0].advanced.Video).toEqual(video.advanced.Video);
  });

  it('does the same for "Archive channel"', () => {
    const archive = builtinPresets().find((p) => p.key === 'archive')!;
    const stuck = { ...archive, advanced: { ...archive.advanced, Audio: { ...archive.advanced.Audio, extract: true } } };
    expect(migrateLegacyPresetVideoDefaults([stuck])[0].advanced.Audio.extract).toBe(false);
  });

  it('turns off keepVideo (-k) on a "Video 1080p"-shaped preset stuck with it on, which leaves the per-stream .f###.mp4/.webm and intermediate .mkv behind', () => {
    const video = builtinPresets().find((p) => p.key === 'video')!;
    const stuck = { ...video, advanced: { ...video.advanced, Video: { ...video.advanced.Video, keepVideo: true } } };
    const migrated = migrateLegacyPresetVideoDefaults([stuck]);
    expect(migrated[0].advanced.Video.keepVideo).toBe(false);
    expect(migrated[0].advanced.Audio).toEqual(video.advanced.Audio);
  });

  it('resets both fields at once when a preset has drifted on both', () => {
    const video = builtinPresets().find((p) => p.key === 'video')!;
    const stuck = { ...video, advanced: { ...video.advanced, Audio: { ...video.advanced.Audio, extract: true }, Video: { ...video.advanced.Video, keepVideo: true } } };
    const migrated = migrateLegacyPresetVideoDefaults([stuck]);
    expect(migrated[0].advanced.Audio.extract).toBe(false);
    expect(migrated[0].advanced.Video.keepVideo).toBe(false);
  });

  it('never touches the Music or Podcast presets, which are supposed to extract audio', () => {
    const presets = builtinPresets();
    const migrated = migrateLegacyPresetVideoDefaults(presets);
    expect(migrated).toEqual(presets);
  });

  it('leaves already-correct presets alone', () => {
    const presets = builtinPresets();
    expect(migrateLegacyPresetVideoDefaults(presets)).toEqual(presets);
  });
});

describe('normalizePresetAdvanced', () => {
  it('backfills a whole missing Segments tab (a preset saved before it existed) from defaults', () => {
    const video = builtinPresets().find((p) => p.key === 'video')!;
    const { Segments, ...advancedWithoutSegments } = video.advanced;
    void Segments;
    const legacy = { ...video, advanced: advancedWithoutSegments as typeof video.advanced };
    const normalized = normalizePresetAdvanced([legacy]);
    expect(normalized[0].advanced.Segments).toEqual(defaultAdvancedState().Segments);
  });

  it('moves clip/SponsorBlock values stored under Files into Segments, instead of dropping them', () => {
    const video = builtinPresets().find((p) => p.key === 'video')!;
    const { Segments: _segments, ...preSplit } = video.advanced;
    const legacy = {
      ...video,
      advanced: {
        ...preSplit,
        Files: { ...video.advanced.Files, clipStart: '1:00', clipEnd: '2:00', sponsorblock: 'Sponsor segments' },
      } as unknown as typeof video.advanced,
    };
    const normalized = normalizePresetAdvanced([legacy]);
    expect(normalized[0].advanced.Segments.clipStart).toBe('1:00');
    expect(normalized[0].advanced.Segments.clipEnd).toBe('2:00');
    expect(normalized[0].advanced.Segments.sponsorblock).toBe('Sponsor segments');
    expect(normalized[0].advanced.Files).not.toHaveProperty('sponsorblock');
  });

  it('lets a real Segments value win over a stale leftover under Files', () => {
    const video = builtinPresets().find((p) => p.key === 'video')!;
    const stale = {
      ...video,
      advanced: {
        ...video.advanced,
        Files: { ...video.advanced.Files, sponsorblock: 'Off' },
        Segments: { ...video.advanced.Segments, sponsorblock: 'Sponsor segments' },
      } as typeof video.advanced,
    };
    expect(normalizePresetAdvanced([stale])[0].advanced.Segments.sponsorblock).toBe('Sponsor segments');
  });

  it('leaves an already-current preset byte-for-byte equal', () => {
    const presets = builtinPresets();
    expect(normalizePresetAdvanced(presets)).toEqual(presets);
  });
});

describe('migrateLegacyBehaviour', () => {
  it('drops the four retired keys (archive/continueDl/partfolder/verbose — Library-rules file flags, or not settings at all) and keeps notify/sleepwake, preserving their on/off state', () => {
    const legacy = [
      { key: 'archive', label: 'x', on: true, flag: 'x', desc: 'x' },
      { key: 'continueDl', label: 'x', on: true, flag: 'x', desc: 'x' },
      { key: 'partfolder', label: 'x', on: true, flag: 'x', desc: 'x' },
      { key: 'verbose', label: 'x', on: true, flag: 'x', desc: 'x' },
      { key: 'notify', label: 'Tell me when the queue empties', on: false, flag: '(yt-dlp-gui)', desc: 'x' },
      { key: 'sleepwake', label: 'Stop the machine sleeping mid-queue', on: false, flag: '(yt-dlp-gui)', desc: 'x' },
    ];
    const migrated = migrateLegacyBehaviour(legacy);
    expect(migrated.map((b) => b.key)).toEqual(['notify', 'sleepwake']);
    expect(migrated.every((b) => b.on === false)).toBe(true);
  });

  it('falls back to the current default for a key an old install never had at all', () => {
    const migrated = migrateLegacyBehaviour([]);
    expect(migrated).toEqual(builtinBehaviour());
  });
});

describe('migrateLegacyAutoUpdate', () => {
  it('maps both retired "check automatically" intervals to the only real automatic check yt-dlp-gui has — on launch', () => {
    expect(migrateLegacyAutoUpdate('Daily')).toBe('On launch');
    expect(migrateLegacyAutoUpdate('Weekly')).toBe('On launch');
  });

  it('leaves the two still-valid values alone', () => {
    expect(migrateLegacyAutoUpdate('On launch')).toBe('On launch');
    expect(migrateLegacyAutoUpdate("Never — I'll do it")).toBe("Never — I'll do it");
  });

  it('falls back to "On launch" for anything unrecognized (missing, corrupt, or simply never saved)', () => {
    expect(migrateLegacyAutoUpdate(undefined)).toBe('On launch');
    expect(migrateLegacyAutoUpdate(null)).toBe('On launch');
    expect(migrateLegacyAutoUpdate(42)).toBe('On launch');
  });
});

describe('expandHome', () => {
  it('expands a leading "~" the way yt-dlp does in -o, and leaves everything else alone', () => {
    expect(expandHome('~')).toBe(os.homedir());
    expect(expandHome('~/Music')).toBe(os.homedir() + '/Music');
    expect(expandHome('/mnt/media')).toBe('/mnt/media');
    expect(expandHome('/mnt/~/media')).toBe('/mnt/~/media');
    expect(expandHome('~other/Music')).toBe('~other/Music');
  });
});

describe('normalizeImportedConfig', () => {
  const video = builtinPresets().find((p) => p.key === 'video')!;

  it('rejects a file without both lists, or with nothing usable in them', () => {
    expect(normalizeImportedConfig({ presets: [] }).ok).toBe(false);
    expect(normalizeImportedConfig(null).ok).toBe(false);
    expect(normalizeImportedConfig({ rules: [], presets: [video] }).ok).toBe(false);
    expect(normalizeImportedConfig({ rules: [{ label: 'no key', tokens: [] }], presets: [video] }).ok).toBe(false);
  });

  it('backfills an export from before the Segments split, so the command builder can never crash on it', () => {
    const { Segments, ...noSegments } = video.advanced;
    void Segments;
    const legacy = { ...video, advanced: { ...noSegments, Files: { ...video.advanced.Files, sponsorblock: 'Sponsor segments' } } };
    const res = normalizeImportedConfig({ rules: builtinRules(), presets: [legacy] });
    if (!res.ok) throw new Error(res.error);
    expect(res.presets[0].advanced.Segments.sponsorblock).toBe('Sponsor segments');
    const rule = res.rules.find((r) => r.key === res.presets[0].ruleKey)!;
    expect(() =>
      buildDownloadCommand(
        { url: 'https://x.test/v', isPlaylist: false, presetKey: video.key, ruleKey: rule.key, tokens: rule.tokens, extras: res.presets[0].extras, advanced: res.presets[0].advanced, fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: true }, libraryRoot: '/lib' },
        {},
      ),
    ).not.toThrow();
  });

  it('points a preset at an existing rule when its own rule is not in the file, and fills missing fields', () => {
    const res = normalizeImportedConfig({
      rules: [{ key: 'mine', tokens: ['Mine', 42, '%(title)s'] }],
      presets: [{ key: 'p1', ruleKey: 'gone', extras: { cover: true, junk: 'yes' } }, { key: 'p1', label: 'duplicate' }],
    });
    if (!res.ok) throw new Error(res.error);
    expect(res.rules).toEqual([{ key: 'mine', label: 'mine', icon: 'ph-folder', tokens: ['Mine', '%(title)s'], removable: true }]);
    expect(res.presets).toHaveLength(1);
    expect(res.presets[0]).toMatchObject({ key: 'p1', label: 'p1', ruleKey: 'mine', body: '', extras: { cover: true } });
    expect(res.presets[0].advanced).toEqual(defaultAdvancedState());
  });

  it('passes a current export through unchanged', () => {
    const res = normalizeImportedConfig(JSON.parse(JSON.stringify({ rules: builtinRules(), presets: builtinPresets() })));
    expect(res).toEqual({ ok: true, rules: builtinRules(), presets: builtinPresets() });
  });
});

describe('loadData', () => {
  it('normalizes saved queue/watched specs like presets, expands a "~" library root and keeps the saved engine channels', async () => {
    dataDir.path = await fs.mkdtemp(path.join(os.tmpdir(), 'yt-dlp-gui-store-'));
    try {
      const video = builtinPresets().find((p) => p.key === 'video')!;
      const { Segments, ...noSegments } = video.advanced;
      void Segments;
      const spec = {
        url: 'https://www.youtube.com/watch?v=abc', isPlaylist: false, presetKey: 'video', ruleKey: 'video', tokens: ['Video', '%(title)s'], extras: {},
        advanced: { ...noSegments, Files: { ...video.advanced.Files, clipStart: '1:00' } },
        fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: true }, libraryRoot: '~/Media',
      };
      const job = { id: 'j1', url: spec.url, title: 't', icon: 'i', status: 'wait', pct: 0, speedMBs: 0, etaSeconds: 0, dest: '', stage: 'queued', fragments: '', presetLabel: 'Video', createdAt: 0, rawLog: [], archivedItems: [] };
      await fs.writeFile(
        path.join(dataDir.path, 'ytdlpgui-data.json'),
        JSON.stringify({
          settings: { libraryRoot: '~/Media' },
          queue: [{ job, spec }],
          watchedPlaylists: [{ id: 'w1', url: spec.url, title: 't', icon: 'i', presetLabel: 'Video', dest: '', spec, addedAt: 0, lastCheckedAt: 0 }],
          engineChannels: { ytdlp: 'nightly', ffmpeg: 'bogus' },
        }),
        'utf8',
      );
      const data = await loadData();
      expect(data.settings.libraryRoot).toBe(os.homedir() + '/Media');
      for (const saved of [data.queue[0].spec, data.watchedPlaylists[0].spec]) {
        expect(saved.advanced.Segments.clipStart).toBe('1:00');
        expect(saved.libraryRoot).toBe(os.homedir() + '/Media');
        expect(() => buildDownloadCommand(saved, {})).not.toThrow();
      }
      expect(data.engineChannels).toEqual({ ytdlp: 'nightly', ffmpeg: 'system', app: 'stable' });
    } finally {
      await fs.rm(dataDir.path, { recursive: true, force: true });
    }
  });
});

describe('built-in rules keep same-title videos apart', () => {
  it('upgrades untouched Video and Podcasts rules to end in the video id, and leaves edited ones alone', () => {
    const fresh = builtinRules();
    const plain = fresh.map((r) => ({ ...r, tokens: r.tokens.map((t) => t.replace(' [%(id)s]', '')) }));
    const migrated = migrateLegacyRuleTokens(plain);
    expect(migrated.find((r) => r.key === 'video')!.tokens.at(-1)).toBe('%(title)s [%(id)s]');
    expect(migrated.find((r) => r.key === 'podcast')!.tokens.at(-1)).toBe('%(upload_date)s - %(title)s [%(id)s]');
    const edited = { ...plain.find((r) => r.key === 'video')!, tokens: ['Video', '%(title)s'] };
    expect(migrateLegacyRuleTokens([edited])[0].tokens).toEqual(['Video', '%(title)s']);
  });
});
