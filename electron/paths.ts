// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { app } from 'electron';
import { accessSync, constants, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export function userDataFile(name: string): string {
  return path.join(app.getPath('userData'), name);
}

/** The real path yt-dlp itself reads its user config from — so yt-dlp-gui's
 *  yt-dlp.conf is the same file a terminal invocation picks up, not a copy. */
export function ytdlpConfPath(): string {
  const home = homedir();
  if (process.platform === 'win32') {
    const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return path.join(appdata, 'yt-dlp', 'config.txt');
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(xdg, 'yt-dlp', 'config');
}

export function defaultLibraryRoot(): string {
  return path.join(homedir(), 'yt-dlp-gui');
}

function candidatePaths(bin: string): string[] {
  const home = homedir();
  if (process.platform === 'win32') return [`${bin}.exe`];
  return [
    `/opt/homebrew/bin/${bin}`,
    `/usr/local/bin/${bin}`,
    `/usr/bin/${bin}`,
    path.join(home, '.local', 'bin', bin),
  ];
}

function which(bin: string): Promise<string | null> {
  return new Promise((resolve) => {
    const finder = process.platform === 'win32' ? 'where' : 'which';
    const p = spawn(finder, [bin]);
    let out = '';
    p.stdout?.on('data', (d) => (out += d.toString()));
    p.on('error', () => resolve(null));
    p.on('close', (code) => {
      const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
      resolve(code === 0 && first ? first : null);
    });
  });
}

// A file without the execute bit (e.g. a yt-dlp download never chmod +x'ed) counts as missing,
// as it does for `which`, instead of failing later at spawn time.
function isRunnable(p: string): boolean {
  if (process.platform === 'win32') return existsSync(p);
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Resolve a binary's absolute path: PATH first, then a handful of common
 *  install locations. Returns null if it can't be found anywhere. */
export async function findBinary(bin: string): Promise<string | null> {
  const onPath = await which(bin);
  if (onPath) return onPath;
  for (const c of candidatePaths(bin)) {
    if (isRunnable(c)) return c;
  }
  return null;
}
