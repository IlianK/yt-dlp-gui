// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { spawn } from 'node:child_process';
import { findBinary } from './paths';
import { APP_VERSION } from '../shared/defaults';
import type { EngineChannels, EngineInfo } from '../shared/types';

export const ENGINE_CHANNELS: { [K in keyof EngineChannels]: string[] } = {
  ytdlp: ['stable', 'nightly', 'master'],
  ffmpeg: ['system'],
  app: ['stable', 'beta'],
};

export function defaultEngineChannels(): EngineChannels {
  return { ytdlp: 'stable', ffmpeg: 'system', app: 'stable' };
}

/** Resets any channel not in ENGINE_CHANNELS to its default: the yt-dlp channel becomes an
 *  `--update-to` argument, so it must be a known name. */
export function normalizeEngineChannels(saved: unknown): EngineChannels {
  const out = defaultEngineChannels();
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  for (const key of Object.keys(out) as (keyof EngineChannels)[]) {
    const v = s[key];
    if (typeof v === 'string' && ENGINE_CHANNELS[key].includes(v)) out[key] = v;
  }
  return out;
}

function run(bin: string, args: string[], timeoutMs = 15_000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(bin, args);
    let stdout = '';
    let stderr = '';
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout?.on('data', (d) => (stdout += d.toString()));
    p.stderr?.on('data', (d) => (stderr += d.toString()));
    p.on('error', (e) => {
      clearTimeout(t);
      resolve({ code: -1, stdout, stderr: String(e) });
    });
    p.on('close', (code) => {
      clearTimeout(t);
      resolve({ code, stdout, stderr });
    });
  });
}

/** Nightly and master builds are releases of their own repositories (tag = version string),
 *  not tags of yt-dlp/yt-dlp. */
export function latestReleaseUrl(channel: string): string {
  const repo = channel === 'nightly' ? 'yt-dlp-nightly-builds' : channel === 'master' ? 'yt-dlp-master-builds' : 'yt-dlp';
  return `https://api.github.com/repos/yt-dlp/${repo}/releases/latest`;
}

// Node's fetch has no overall deadline of its own; an unreachable GitHub
// would otherwise hold up whoever is waiting on probeEngines.
const LATEST_LOOKUP_TIMEOUT_MS = 8000;

async function latestYtdlpRelease(channel: string): Promise<string | null> {
  try {
    const res = await fetch(latestReleaseUrl(channel), {
      headers: { 'User-Agent': 'yt-dlp-gui-app' },
      signal: AbortSignal.timeout(LATEST_LOOKUP_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const json: any = await res.json();
    return typeof json.tag_name === 'string' ? json.tag_name.replace(/^nightly\.|^master\./, '') : null;
  } catch {
    return null;
  }
}

/** `checkLatest: false` (Check automatically = "Never") skips the GitHub lookup;
 *  the yt-dlp row then reports the installed version, as when the lookup fails. */
export async function probeEngines(channels: EngineChannels, opts: { checkLatest: boolean } = { checkLatest: true }): Promise<EngineInfo[]> {
  const [ytdlpPath, ffmpegPath] = await Promise.all([findBinary('yt-dlp'), findBinary('ffmpeg')]);

  const ytdlpVersion = ytdlpPath ? (await run(ytdlpPath, ['--version'], 8000)).stdout.trim() : '';
  const ffmpegRaw = ffmpegPath ? (await run(ffmpegPath, ['-version'], 8000)).stdout : '';
  const ffmpegVersion = /ffmpeg version (\S+)/.exec(ffmpegRaw)?.[1] || '';

  const ytdlpLatest = ytdlpPath && opts.checkLatest ? await latestYtdlpRelease(channels.ytdlp) : null;

  const ytdlp: EngineInfo = {
    key: 'ytdlp', name: 'yt-dlp', role: 'the downloader itself', icon: 'ph-download-simple',
    version: ytdlpVersion || 'not found', latest: ytdlpLatest || ytdlpVersion || 'unknown',
    path: ytdlpPath || '', channels: [...ENGINE_CHANNELS.ytdlp], channel: channels.ytdlp,
    state: !ytdlpPath ? 'missing' : ytdlpLatest && ytdlpLatest !== ytdlpVersion ? 'outdated' : 'current',
  };
  const ffmpeg: EngineInfo = {
    key: 'ffmpeg', name: 'ffmpeg', role: 'converts, remuxes, embeds', icon: 'ph-waveform',
    version: ffmpegVersion || 'not found', latest: ffmpegVersion || 'unknown',
    path: ffmpegPath || '', channels: [...ENGINE_CHANNELS.ffmpeg], channel: 'system',
    state: !ffmpegPath ? 'missing' : 'current',
  };
  const app: EngineInfo = {
    key: 'app', name: 'yt-dlp-gui', role: 'this app', icon: 'ph-app-window',
    version: APP_VERSION, latest: APP_VERSION, path: '', channels: [...ENGINE_CHANNELS.app], channel: channels.app,
    state: 'current',
  };
  return [ytdlp, ffmpeg, app];
}

export async function updateYtdlp(bin: string, channel: string): Promise<{ ok: boolean; message: string; version?: string }> {
  const args = channel === 'stable' ? ['-U'] : ['--update-to', channel];
  const { code, stdout, stderr } = await run(bin, args, 60_000);
  const version = (await run(bin, ['--version'], 8000)).stdout.trim();
  if (code === 0) return { ok: true, message: stdout.trim() || 'Updated.', version };
  // Drop yt-dlp's "ERROR: " prefix; store.ts already prefixes "Couldn't update yt-dlp: ".
  const raw = (stderr || stdout).trim() || 'Update failed.';
  return { ok: false, message: raw.replace(/^ERROR:\s*/i, ''), version };
}
