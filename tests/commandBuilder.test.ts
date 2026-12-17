// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { buildDownloadCommand, archivePath, outputTemplate } from '@shared/commandBuilder';
import { ACCESS_FIELDS, defaultFieldState } from '@shared/fields';
import { builtinPresets, builtinRules } from '@shared/defaults';
import type { DownloadSpec } from '@shared/types';

const access = defaultFieldState(ACCESS_FIELDS);
const rules = builtinRules();
const presets = builtinPresets();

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
    libraryRoot: '/home/user/yt-dlp-gui',
    ...overrides,
  };
}

describe('buildDownloadCommand', () => {
  it('builds a music download with extraction, opus, and the output template', () => {
    const built = buildDownloadCommand(specFor('music'), access);
    expect(built.argv).toContain('-x');
    expect(built.argv).toEqual(expect.arrayContaining(['--audio-format', 'opus']));
    const oIndex = built.argv.indexOf('-o');
    expect(oIndex).toBeGreaterThanOrEqual(0);
    expect(built.argv[built.argv.indexOf('-P') + 1]).toBe('/home/user/yt-dlp-gui');
    expect('/home/user/yt-dlp-gui/' + built.argv[oIndex + 1]).toBe(outputTemplate('/home/user/yt-dlp-gui', rules.find((r) => r.key === 'music')!.tokens));
    expect(built.argv.at(-1)).toBe('https://www.youtube.com/watch?v=abc123');
  });

  it('resumes and skips overwriting when file flags are on', () => {
    const built = buildDownloadCommand(specFor('music'), access);
    expect(built.argv).toContain('-c');
    expect(built.argv).toContain('--no-overwrites');
    expect(built.argv).toEqual(expect.arrayContaining(['--download-archive', archivePath('/home/user/yt-dlp-gui')]));
  });

  it('omits resume/no-overwrite flags when file flags are off', () => {
    const built = buildDownloadCommand(
      specFor('music', { fileFlags: { archive: false, restrict: false, nooverwrite: false, continueDl: false, partfolder: false } }),
      access,
    );
    expect(built.argv).not.toContain('-c');
    expect(built.argv).not.toContain('--no-overwrites');
    expect(built.argv).not.toContain('--download-archive');
  });

  it('"Never overwrite" off means --force-overwrites, not just the absence of --no-overwrites — otherwise a repeat download of an existing file hits an ambiguous half-skip in yt-dlp that crashes ffmpeg in postprocessing', () => {
    const off = buildDownloadCommand(specFor('music', { fileFlags: { archive: true, restrict: false, nooverwrite: false, continueDl: true, partfolder: false } }), access);
    expect(off.argv).toContain('--force-overwrites');
    expect(off.argv).not.toContain('--no-overwrites');
    const on = buildDownloadCommand(specFor('music', { fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: false } }), access);
    expect(on.argv).toContain('--no-overwrites');
    expect(on.argv).not.toContain('--force-overwrites');
  });

  it('"Never overwrite" also covers converted files: -x replaces an existing file of the same name unless --no-post-overwrites is given', () => {
    const on = buildDownloadCommand(specFor('music', { fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: false } }), access);
    expect(on.argv).toContain('--no-post-overwrites');
    const off = buildDownloadCommand(specFor('music', { fileFlags: { archive: true, restrict: false, nooverwrite: false, continueDl: true, partfolder: false } }), access);
    expect(off.argv).not.toContain('--no-post-overwrites');
  });

  it('a playlist in "only new" mode relies on the archive alone — --break-on-existing stopped the run at the first archived item with exit 101', () => {
    const built = buildDownloadCommand(
      specFor('video', { isPlaylist: true, playlist: { mode: 'new', range: '', order: 'Playlist order', folder: 'Use library rule' } }),
      access,
    );
    expect(built.argv).not.toContain('--break-on-existing');
    expect(built.argv).toEqual(expect.arrayContaining(['--download-archive', archivePath('/home/user/yt-dlp-gui')]));
  });

  it('a playlist range mode passes --playlist-items', () => {
    const built = buildDownloadCommand(
      specFor('video', { isPlaylist: true, playlist: { mode: 'range', range: '1-10,15', order: 'Playlist order', folder: 'Use library rule' } }),
      access,
    );
    expect(built.argv).toEqual(expect.arrayContaining(['--playlist-items', '1-10,15']));
  });

  it('one folder per playlist inserts %(playlist)s ahead of the rule tokens', () => {
    const spec = specFor('video', {
      isPlaylist: true,
      playlist: { mode: 'all', range: '', order: 'Playlist order', folder: 'One folder named after the playlist' },
    });
    const built = buildDownloadCommand(spec, access);
    const oIndex = built.argv.indexOf('-o');
    expect(built.argv[oIndex + 1]).toContain('%(playlist)s/');
  });

  it("a per-download Network field set to 'use the default' inherits the Settings value", () => {
    const spec = specFor('music');
    const built = buildDownloadCommand(spec, { ...access, rate: '1M' });
    expect(built.argv).toEqual(expect.arrayContaining(['-r', '1M']));
  });

  it('an explicit per-download Network override wins over Settings', () => {
    const preset = presets.find((p) => p.key === 'music')!;
    const advanced = JSON.parse(JSON.stringify(preset.advanced));
    advanced.Network.rate = '8M';
    const built = buildDownloadCommand(specFor('music', { advanced }), { ...access, rate: '1M' });
    expect(built.argv).toEqual(expect.arrayContaining(['-r', '8M']));
    expect(built.argv).not.toEqual(expect.arrayContaining(['-r', '1M']));
  });

  it('extras chips add their flags exactly once even if Advanced already added the same one', () => {
    const preset = presets.find((p) => p.key === 'music')!;
    const built = buildDownloadCommand(specFor('music', { extras: { ...preset.extras, cover: true } }), access);
    const count = built.argv.filter((a) => a === '--embed-thumbnail').length;
    expect(count).toBe(1);
  });

  it('never applies Video-tab flags once audio extraction is on — they would produce a fake .mp4', () => {
    const built = buildDownloadCommand(specFor('music'), access);
    expect(built.argv).not.toContain('--remux-video');
    expect(built.argv).not.toContain('--recode-video');
    expect(built.argv).not.toContain('--embed-chapters');
    expect(built.argv).not.toEqual(expect.arrayContaining(['-S', 'res:1080']));
    // the audio extraction itself is still there
    expect(built.argv).toContain('-x');
    expect(built.argv).toEqual(expect.arrayContaining(['--audio-format', 'opus']));
  });

  it('applies Video-tab flags normally when not extracting audio', () => {
    const built = buildDownloadCommand(specFor('video'), access);
    expect(built.argv).toEqual(expect.arrayContaining(['--remux-video', 'mp4']));
    expect(built.argv).not.toContain('-x');
  });

  it('never applies the Audio tab\'s codec/quality/loudness once audio is NOT being extracted — a plain video download must not carry --audio-format/--audio-quality with nothing to act on', () => {
    const built = buildDownloadCommand(specFor('video'), access);
    expect(built.argv).not.toContain('--audio-format');
    expect(built.argv).not.toContain('--audio-quality');
    expect(built.argv).not.toContain('--postprocessor-args');
  });

  it('the default "Video 1080p" preset never carries -k — it would leave the per-stream intermediates (.f###.mp4/.webm, the temp .mkv) behind next to the real output', () => {
    const built = buildDownloadCommand(specFor('video'), access);
    expect(built.argv).not.toContain('-k');
  });

  it('skips embedding/converting subtitles into a container that no longer exists once audio is extracted', () => {
    const built = buildDownloadCommand(specFor('music'), access);
    expect(built.argv).not.toContain('--embed-subs');
    expect(built.argv).not.toContain('--convert-subs');
  });

  it('"hide files until finished" adds --part --no-mtime when on, and nothing when off — a Library-rules file flag, not a separate behaviour setting', () => {
    const on = buildDownloadCommand(specFor('music', { fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: true } }), access);
    expect(on.argv).toEqual(expect.arrayContaining(['--part', '--no-mtime']));
    const off = buildDownloadCommand(specFor('music', { fileFlags: { archive: true, restrict: false, nooverwrite: true, continueDl: true, partfolder: false } }), access);
    expect(off.argv).not.toContain('--part');
  });

  it('a Mix/Radio link (list=RD…) is never forced to --no-playlist — it resolves as a real list most of the time', () => {
    const built = buildDownloadCommand(
      specFor('music', { url: 'https://www.youtube.com/watch?v=esND3vpikGs&list=RDesND3vpikGs&index=1', isPlaylist: true, playlist: { mode: 'all', range: '', order: 'Playlist order', folder: 'Use library rule' } }),
      access,
    );
    expect(built.argv).not.toContain('--no-playlist');
    expect(built.argv).toContain('--yes-playlist');
  });

  it('a clip start/end turns into one --download-sections range, plus a keyframe cut', () => {
    const preset = presets.find((p) => p.key === 'video')!;
    const advanced = JSON.parse(JSON.stringify(preset.advanced));
    advanced.Segments.clipStart = '1:00';
    advanced.Segments.clipEnd = '2:30';
    const built = buildDownloadCommand(specFor('video', { advanced }), access);
    expect(built.argv).toEqual(expect.arrayContaining(['--download-sections', '*1:00-2:30']));
    expect(built.argv).toContain('--force-keyframes-at-cuts');
  });

  it('an open-ended clip (only a start, or only an end) still works', () => {
    const preset = presets.find((p) => p.key === 'video')!;
    const startOnly = JSON.parse(JSON.stringify(preset.advanced));
    startOnly.Segments.clipStart = '5:00';
    expect(buildDownloadCommand(specFor('video', { advanced: startOnly }), access).argv).toEqual(expect.arrayContaining(['--download-sections', '*5:00-inf']));
    const endOnly = JSON.parse(JSON.stringify(preset.advanced));
    endOnly.Segments.clipEnd = '5:00';
    expect(buildDownloadCommand(specFor('video', { advanced: endOnly }), access).argv).toEqual(expect.arrayContaining(['--download-sections', '*0-5:00']));
  });

  it('omits --download-sections entirely when no clip range is set', () => {
    const built = buildDownloadCommand(specFor('video'), access);
    expect(built.argv).not.toContain('--download-sections');
    expect(built.argv).not.toContain('--force-keyframes-at-cuts');
  });

  it('SponsorBlock category choice comes from the real Advanced field, not a hardcoded chip', () => {
    const preset = presets.find((p) => p.key === 'video')!;
    const off = buildDownloadCommand(specFor('video'), access);
    expect(off.argv).not.toContain('--sponsorblock-remove');
    const advanced = JSON.parse(JSON.stringify(preset.advanced));
    advanced.Segments.sponsorblock = 'Sponsor + intro/outro';
    const on = buildDownloadCommand(specFor('video', { advanced }), access);
    expect(on.argv).toEqual(expect.arrayContaining(['--sponsorblock-remove', 'sponsor,intro,outro']));
  });

  it('never emits an argv entry for an option with no real effect', () => {
    const built = buildDownloadCommand(specFor('archive'), access);
    expect(built.argv).not.toContain('');
  });
});
