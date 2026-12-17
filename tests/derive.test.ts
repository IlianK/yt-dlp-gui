// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { substitutedExample, deriveQueueSummary, deriveGlobalSearchResults } from '../src/state/derive';
import type { YtDlpGuiStore } from '../src/state/store';
import type { QueueJob, HistoryEntry, ArchiveEntry, ArchiveMeta } from '@shared/types';

// Only the fields a test needs are given; every other store member is a no-op function, enough
// for derive functions that only reference an action.
function fakeStore(overrides: Record<string, unknown>): YtDlpGuiStore {
  const target: Record<string, unknown> = {};
  const proxy = new Proxy(target, {
    get: (t, prop) => (prop in t ? t[prop as string] : typeof prop === 'symbol' ? undefined : () => {}),
  });
  Object.assign(proxy, overrides);
  return proxy as unknown as YtDlpGuiStore;
}

function jobFor(overrides: Partial<QueueJob> = {}): QueueJob {
  return {
    id: 'job1', url: 'https://www.youtube.com/watch?v=abc', title: 'A Song', icon: 'ph-vinyl-record',
    status: 'wait', pct: 0, speedMBs: 0, etaSeconds: 0, dest: '/home/user/yt-dlp-gui/Music/',
    stage: 'queued', fragments: '', presetLabel: 'Music', createdAt: Date.now(),
    rawLog: [], archivedItems: [],
    ...overrides,
  };
}

describe('substitutedExample', () => {
  it('fills in plain %(field)s tokens from the sample map', () => {
    const out = substitutedExample('~/yt-dlp-gui', ['Music', '%(artist)s', '%(title)s'], { '%(artist)s': 'Radiohead', '%(title)s': 'Nude' });
    expect(out).toBe('~/yt-dlp-gui/Music/Radiohead/Nude.ext');
  });

  it('resolves yt-dlp\'s multi-field fallback syntax as one combined sample lookup, not per-field', () => {
    const out = substitutedExample('~/yt-dlp-gui', ['%(artist,uploader)s'], { '%(artist,uploader)s': 'Kurzgesagt' });
    expect(out).toBe('~/yt-dlp-gui/Kurzgesagt.ext');
  });

  it('falls back to a stripped version of the token itself when nothing in the sample map matches, rather than printing yt-dlp\'s literal "NA"', () => {
    // The fallback strips only the %() characters, so the trailing "s" of %(field)s stays.
    const out = substitutedExample('~/yt-dlp-gui', ['%(some_unmapped_field)s'], {});
    expect(out).toBe('~/yt-dlp-gui/some_unmapped_fields.ext');
  });

  it('swaps in the requested extension in place of the trailing %(ext)s', () => {
    const out = substitutedExample('~/yt-dlp-gui', ['%(title)s'], { '%(title)s': 'Track' }, 'opus');
    expect(out).toBe('~/yt-dlp-gui/Track.opus');
  });
});

describe('deriveQueueSummary', () => {
  it('counts each status bucket and reports the live configured slot count, not a hardcoded default', () => {
    const st = fakeStore({
      queue: [jobFor({ status: 'run' }), jobFor({ status: 'wait' }), jobFor({ status: 'paused' }), jobFor({ status: 'done' }), jobFor({ status: 'done' })],
      settings: { parallelSlots: 5 },
    });
    expect(deriveQueueSummary(st)).toBe('1 running · 2 queued · 2 finished · 5 parallel slots');
  });

  it('reflects a changed parallelSlots value — not the shared/defaults.ts constant', () => {
    const st = fakeStore({ queue: [], settings: { parallelSlots: 1 } });
    expect(deriveQueueSummary(st)).toContain('1 parallel slots');
  });
});

describe('deriveGlobalSearchResults', () => {
  const historyEntry: HistoryEntry = {
    id: 'h1', when: Date.now(), title: 'Kurzgesagt — Immune System', kind: 'Video',
    dest: '/home/user/yt-dlp-gui/Video/Kurzgesagt/', size: '120 MB', sourceUrl: 'https://youtube.com/watch?v=x',
  };
  const archiveEntry: ArchiveEntry = { extractor: 'youtube', id: 'zzz999' };
  const archiveMetaEntry: ArchiveMeta = {
    videoId: 'zzz999', title: 'Lofi Beats to Code To', kind: 'Audio',
    dest: '/home/user/yt-dlp-gui/Music/Lofi/', sourceUrl: 'https://youtube.com/watch?v=zzz999', addedAt: Date.now(),
  };

  function searchStore() {
    return fakeStore({
      queue: [jobFor({ id: 'qjob', title: 'Currently Downloading This', dest: '/home/user/yt-dlp-gui/Video/' })],
      history: [historyEntry],
      archiveEntries: [archiveEntry],
      archiveMeta: { zzz999: archiveMetaEntry },
    });
  }

  it('returns nothing for a blank query rather than dumping every row', () => {
    expect(deriveGlobalSearchResults(searchStore(), '   ')).toEqual([]);
  });

  it('matches a running queue job by title', () => {
    const results = deriveGlobalSearchResults(searchStore(), 'currently downloading');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ category: 'Queue', title: 'Currently Downloading This' });
  });

  it('matches a history entry by title, case-insensitively', () => {
    const results = deriveGlobalSearchResults(searchStore(), 'IMMUNE SYSTEM');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ category: 'History', title: 'Kurzgesagt — Immune System' });
  });

  it('matches an archive entry via its yt-dlp-gui-side archiveMeta title, not just the raw id', () => {
    const results = deriveGlobalSearchResults(searchStore(), 'lofi beats');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ category: 'Archive', title: 'Lofi Beats to Code To' });
  });

  it('also matches an archive entry by its raw id when there is no title for it yet', () => {
    const results = deriveGlobalSearchResults(searchStore(), 'zzz999');
    expect(results.some((r) => r.category === 'Archive')).toBe(true);
  });

  it('returns no results when nothing anywhere matches', () => {
    expect(deriveGlobalSearchResults(searchStore(), 'no such thing exists')).toEqual([]);
  });
});
