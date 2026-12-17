// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { countArchiveIds, clearArchiveFile, removeIdsFromArchive, appendArchiveIds, listArchiveEntries } from '../electron/ytdlpBin';

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yt-dlp-gui-archive-'));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

async function writeArchive(lines: string[]) {
  await fs.writeFile(path.join(dir, 'archive.txt'), lines.join('\n') + '\n', 'utf8');
}

describe('archive.txt editing', () => {
  it('counts ids from real lines, ignoring blanks', async () => {
    await writeArchive(['youtube abc123', 'youtube def456', '', 'soundcloud ghi789']);
    expect(await countArchiveIds(dir)).toBe(3);
  });

  it('reports zero for a missing archive file rather than throwing', async () => {
    expect(await countArchiveIds(dir)).toBe(0);
  });

  it('removes only the matching id, regardless of extractor prefix', async () => {
    await writeArchive(['youtube abc123', 'youtube def456', 'soundcloud abc123']);
    const removed = await removeIdsFromArchive(dir, ['abc123']);
    expect(removed).toBe(2);
    expect(await countArchiveIds(dir)).toBe(1);
    const left = await fs.readFile(path.join(dir, 'archive.txt'), 'utf8');
    expect(left).toContain('def456');
    expect(left).not.toContain('abc123');
  });

  it('removes nothing and reports 0 for an id that is not present', async () => {
    await writeArchive(['youtube abc123']);
    expect(await removeIdsFromArchive(dir, ['zzz999'])).toBe(0);
    expect(await countArchiveIds(dir)).toBe(1);
  });

  it('clearArchiveFile deletes the file outright', async () => {
    await writeArchive(['youtube abc123']);
    await clearArchiveFile(dir);
    expect(await countArchiveIds(dir)).toBe(0);
    // and doesn't throw when called again on an already-missing file
    await expect(clearArchiveFile(dir)).resolves.toBeUndefined();
  });

  it('appendArchiveIds adds only the ids not already recorded, onto a missing file too', async () => {
    await appendArchiveIds(dir, ['abc123', 'def456']);
    expect((await listArchiveEntries(dir)).map((e) => e.id).sort()).toEqual(['abc123', 'def456']);
    await appendArchiveIds(dir, ['abc123', 'ghi789']);
    expect((await listArchiveEntries(dir)).map((e) => e.id).sort()).toEqual(['abc123', 'def456', 'ghi789']);
  });

  it('appendArchiveIds is a no-op when everything given is already recorded', async () => {
    await writeArchive(['youtube abc123']);
    await appendArchiveIds(dir, ['abc123']);
    const raw = await fs.readFile(path.join(dir, 'archive.txt'), 'utf8');
    expect(raw).toBe('youtube abc123\n');
  });
});
