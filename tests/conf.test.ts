// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// conf.ts writes to yt-dlp's real user-config path — point it at a scratch
// directory instead.
const { confFile } = vi.hoisted(() => ({ confFile: { path: '' } }));
vi.mock('../electron/paths', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../electron/paths')>()),
  ytdlpConfPath: () => confFile.path,
}));

import { writeConfFile, isGeneratedConf, readConfFile, effectiveConfPath, ytdlpUserConfigCandidates, GENERATED_CONF_MARKER } from '../electron/conf';
import { builtinPresets, builtinRules, builtinBehaviour, MAX_PARALLEL_SLOTS } from '@shared/defaults';
import { ACCESS_FIELDS, defaultFieldState } from '@shared/fields';
import type { AppData } from '@shared/types';

function appData(): AppData {
  return {
    settings: {
      libraryRoot: '/home/user/yt-dlp-gui',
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
    engineChannels: { ytdlp: 'stable', ffmpeg: 'system', app: 'stable' },
  };
}

let dir: string;
// The other places yt-dlp looks for a user config are derived from these, so
// every test runs against a scratch home instead of the real one.
const ENV_KEYS = ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'APPDATA', 'appdata'] as const;
let savedEnv: Record<string, string | undefined>;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yt-dlp-gui-conf-'));
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.HOME = dir;
  process.env.USERPROFILE = dir;
  process.env.XDG_CONFIG_HOME = path.join(dir, '.config');
  confFile.path = path.join(dir, '.config', 'yt-dlp', 'config');
});

afterEach(async () => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  await fs.rm(dir, { recursive: true, force: true });
});

async function put(rel: string, text: string) {
  const p = path.join(dir, rel);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, text, 'utf8');
  return p;
}

describe('writeConfFile', () => {
  it('creates the config (and its folder) when there is none yet', async () => {
    expect(await writeConfFile(appData())).toBe(true);
    const text = await fs.readFile(confFile.path, 'utf8');
    expect(text.startsWith(GENERATED_CONF_MARKER)).toBe(true);
    expect(text).toContain('--download-archive');
  });

  it('keeps a config it generated itself in sync with Settings', async () => {
    await writeConfFile(appData());
    const data = appData();
    data.settings.fileFlags.archive = false;
    expect(await writeConfFile(data)).toBe(true);
    expect(await fs.readFile(confFile.path, 'utf8')).not.toContain('--download-archive');
  });

  it("never touches a config the user wrote themselves — the user's terminal setup survives", async () => {
    await fs.mkdir(path.dirname(confFile.path), { recursive: true });
    const own = '# my own setup\n--embed-subs\n-o "~/Videos/%(title)s.%(ext)s"\n';
    await fs.writeFile(confFile.path, own, 'utf8');
    expect(await writeConfFile(appData())).toBe(false);
    expect(await fs.readFile(confFile.path, 'utf8')).toBe(own);
  });

  it('leaves the file alone once the user deletes the marker line from a generated config', async () => {
    await writeConfFile(appData());
    const edited = (await fs.readFile(confFile.path, 'utf8')).split('\n').slice(1).join('\n') + '\n--embed-subs\n';
    await fs.writeFile(confFile.path, edited, 'utf8');
    expect(await writeConfFile(appData())).toBe(false);
    expect(await fs.readFile(confFile.path, 'utf8')).toBe(edited);
  });

  it('leaves even an emptied file alone — the marker line is gone', async () => {
    await fs.mkdir(path.dirname(confFile.path), { recursive: true });
    await fs.writeFile(confFile.path, '', 'utf8');
    expect(await writeConfFile(appData())).toBe(false);
    expect(await fs.readFile(confFile.path, 'utf8')).toBe('');
  });

  // yt-dlp reads only the first user config it finds, so a file of ours would either hide the
  // user's or be ignored behind it.
  for (const rel of ['.yt-dlp/config', '.yt-dlp/config.txt', 'yt-dlp.conf', 'yt-dlp.conf.txt', '.config/yt-dlp/config.txt', '.config/yt-dlp.conf']) {
    it(`does not create a config when the user already has ~/${rel}`, async () => {
      const theirs = await put(rel, '--embed-subs\n');
      expect(await writeConfFile(appData())).toBe(false);
      await expect(fs.access(confFile.path)).rejects.toThrow();
      expect(await fs.readFile(theirs, 'utf8')).toBe('--embed-subs\n');
    });
  }

  it("does not create one next to a config under %appdata%", async () => {
    process.env.appdata = process.env.APPDATA = path.join(dir, 'AppData');
    await put('AppData/yt-dlp/config', '--embed-subs\n');
    expect(await writeConfFile(appData())).toBe(false);
    await expect(fs.access(confFile.path)).rejects.toThrow();
  });

  it('keeps updating a config it generated itself, whatever else exists', async () => {
    await writeConfFile(appData());
    await put('.yt-dlp/config', '--embed-subs\n');
    const data = appData();
    data.settings.fileFlags.archive = false;
    expect(await writeConfFile(data)).toBe(true);
    expect(await fs.readFile(confFile.path, 'utf8')).not.toContain('--download-archive');
  });
});

describe('the config a terminal yt-dlp reads', () => {
  it("lists yt-dlp's own user-config lookup order", () => {
    process.env.appdata = process.env.APPDATA = path.join(dir, 'AppData');
    const xdg = path.join(dir, '.config');
    const appdata = path.join(dir, 'AppData');
    expect(ytdlpUserConfigCandidates()).toEqual([
      path.join(xdg, 'yt-dlp.conf'), path.join(xdg, 'yt-dlp', 'config'), path.join(xdg, 'yt-dlp', 'config.txt'),
      path.join(appdata, 'yt-dlp.conf'), path.join(appdata, 'yt-dlp', 'config'), path.join(appdata, 'yt-dlp', 'config.txt'),
      path.join(dir, 'yt-dlp.conf'), path.join(dir, 'yt-dlp.conf.txt'), path.join(dir, '.yt-dlp', 'config'), path.join(dir, '.yt-dlp', 'config.txt'),
    ]);
  });

  it("is the user's own one when they have one, otherwise where yt-dlp-gui creates its own", async () => {
    expect(await effectiveConfPath()).toBe(confFile.path);
    const later = await put('.yt-dlp/config', '-x\n');
    expect(await effectiveConfPath()).toBe(later);
    const earlier = await put('.config/yt-dlp/config.txt', '-x\n');
    expect(await effectiveConfPath()).toBe(earlier);
  });

  it('is read without a leading BOM, so a plain startsWith(marker) agrees with isGeneratedConf', async () => {
    const p = await put('.config/yt-dlp/config', `﻿${GENERATED_CONF_MARKER}\n-x\n`);
    const text = await readConfFile(p);
    expect(text.startsWith(GENERATED_CONF_MARKER)).toBe(true);
    expect(isGeneratedConf(text)).toBe(true);
    expect(await readConfFile(path.join(dir, 'missing'))).toBe('');
  });
});

describe('isGeneratedConf', () => {
  it('only recognizes the marker on the first line', () => {
    expect(isGeneratedConf(`${GENERATED_CONF_MARKER} — kept in sync with Settings\n-o x`)).toBe(true);
    expect(isGeneratedConf(`\uFEFF${GENERATED_CONF_MARKER}\n-o x`)).toBe(true);
    expect(isGeneratedConf(`--embed-subs\n${GENERATED_CONF_MARKER}`)).toBe(false);
    expect(isGeneratedConf('# generated by me\n')).toBe(false);
  });
});
