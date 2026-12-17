// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useYtDlpGui } from '../src/state/store';
import * as derive from '../src/state/derive';
import type { YtDlpGuiApi, ProbeResponse } from '@shared/ipc';
import type { AdvTab, ResolvedPlaylist, ResolvedSingle } from '@shared/types';

// The store touches window.ytdlpgui / navigator.clipboard only inside actions, so stubbing them
// after the imports is early enough.
const api = {
  probeUrl: vi.fn<(url: string) => Promise<ProbeResponse>>(),
  startDownload: vi.fn(async (_payload: unknown) => ({})),
  saveAll: vi.fn(async () => {}),
};
const ytdlpgui = new Proxy(api as unknown as Record<string, unknown>, {
  get: (t, prop) => (prop in t ? t[prop as string] : async () => undefined),
}) as unknown as YtDlpGuiApi;
vi.stubGlobal('window', { ytdlpgui, addEventListener: () => {} });

const initial = useYtDlpGui.getState();
const st = () => useYtDlpGui.getState();

beforeEach(() => {
  vi.useFakeTimers();
  useYtDlpGui.setState(initial, true);
  api.probeUrl.mockReset();
  api.startDownload.mockClear();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

function single(overrides: Partial<ResolvedSingle> = {}): ResolvedSingle {
  return {
    kind: 'single', url: 'https://www.youtube.com/watch?v=abc', title: 'Real Title', uploader: 'Real Channel', site: 'Youtube',
    date: 'Aug 2019', views: '1K views', duration: '3:00', notes: [], alreadyInArchive: false, videoId: 'abc',
    formats: [
      { label: 'Best audio only', code: '251 · opus', size: '3 MB' },
      { label: 'Best audio, converted', code: '-x --audio-format opus', size: '3 MB' },
      { label: 'Best video + audio', code: '137+251 · 1080p', size: '90 MB' },
    ],
    ...overrides,
  };
}

function playlist(overrides: Partial<ResolvedPlaylist> = {}): ResolvedPlaylist {
  return {
    kind: 'playlist', url: 'https://www.youtube.com/playlist?list=PL1', title: 'My Mix', uploader: 'Some Channel', site: 'Youtube',
    count: 10, totalLabel: '10 items · 1:00:00', totalDurationSec: 3600, newCount: 10,
    ...overrides,
  };
}

describe('"Strip sponsors" chip', () => {
  it('reads and writes Advanced → Segments, the field the command actually uses', () => {
    const chip = () => derive.deriveExtraChips(st()).find((c) => c.key === 'sponsor')!;
    expect(chip().bg).toBe('transparent'); // off by default, like Segments.sponsorblock
    chip().toggle();
    expect(st().draft.advanced.Segments.sponsorblock).toBe('Sponsor segments');
    expect(st().draft.advanced.Files.sponsorblock).toBeUndefined();
    expect(derive.deriveCommand(st()).cmdLine).toContain('--sponsorblock-remove sponsor');
    chip().toggle();
    expect(st().draft.advanced.Segments.sponsorblock).toBe('Off');
  });
});

describe('Format radio', () => {
  it('follows the preset instead of always marking "converted"', () => {
    useYtDlpGui.setState({ resolved: single() });
    st().pickPreset('video');
    expect(derive.deriveFormats(st()).map((f) => f.on)).toEqual([false, false, true]);
    st().pickPreset('podcast');
    const podcast = derive.deriveFormats(st());
    expect(podcast[1].on).toBe(true);
    expect(podcast[1].code).toBe('-x --audio-format m4a');
  });

  it('keeps a converting codec when switching back to "converted"', () => {
    useYtDlpGui.setState({ resolved: single() });
    st().pickPreset('podcast');
    st().pickFormat(2);
    st().pickFormat(1);
    expect(st().draft.advanced.Audio).toMatchObject({ extract: true, audioCodec: 'm4a / aac (source, 128k)' });
  });
});

describe('approxPlaylistSize', () => {
  it('uses an explicit bitrate label and leaves the "≈" to the caller', () => {
    st().pickPreset('music');
    st().setAdvField('Audio', 'audioCodec', 'mp3 (converted)');
    st().setAdvField('Audio', 'audioQuality', '320 kbps');
    useYtDlpGui.setState({ resolved: playlist() });
    // 320 kbps × 3600 s = 144,000,000 bytes.
    expect(derive.approxPlaylistSize(st())).toBe('137 MB');
  });
});

describe('"Lands at" preview', () => {
  it('uses real metadata for a single, the token\'s own default where the probe has nothing, and the real year', () => {
    st().pickPreset('music');
    useYtDlpGui.setState({ resolved: single() });
    expect(derive.deriveDownloadExample(st())).toBe('~/yt-dlp-gui/Music/Real Channel/Singles/Real Title.opus');
    st().pickPreset('video');
    expect(derive.deriveDownloadExample(st())).toBe('~/yt-dlp-gui/Video/Real Channel/2019/Real Title [abc].mp4');
  });

  it('uses the playlist title and uploader, and placeholders for per-item values', () => {
    st().pickPreset('music');
    useYtDlpGui.setState({ resolved: playlist() });
    expect(derive.deriveDownloadExample(st())).toBe('~/yt-dlp-gui/Music/Some Channel/My Mix/<title>.opus');
    st().pickPreset('video');
    expect(derive.deriveDownloadExample(st())).toBe('~/yt-dlp-gui/Video/Some Channel/<year>/<title> [<id>].mp4');
  });

  it('guesses the extension from the format settings, not the preset key', () => {
    useYtDlpGui.setState({ resolved: single() });
    st().pickPreset('music');
    st().pickFormat(2); // video + audio on the Music preset
    expect(derive.guessExtension(st())).toBe('mp4');
    st().pickPreset('archive'); // container left as downloaded
    expect(derive.guessExtension(st())).toBe('webm');
  });

  it('keeps a "/" in a value inside one folder, the way yt-dlp writes it', () => {
    st().pickPreset('video');
    useYtDlpGui.setState({ resolved: single({ uploader: 'AC/DC', title: 'Live 1/2' }) });
    expect(derive.deriveDownloadExample(st())).toBe('~/yt-dlp-gui/Video/AC⧸DC/2019/Live 1⧸2 [abc].mp4');
    st().setFileFlag('restrict', true);
    expect(derive.deriveDownloadExample(st())).toBe('~/yt-dlp-gui/Video/AC_DC/2019/Live 1_2 [abc].mp4');
  });

  it("doesn't take the site name a single video falls back to for a real uploader", () => {
    st().pickPreset('video');
    useYtDlpGui.setState({ resolved: single({ uploader: 'Youtube', site: 'Youtube' }) });
    expect(derive.deriveDownloadExample(st())).toBe('~/yt-dlp-gui/Video/<uploader>/2019/Real Title [abc].mp4');
  });

  it('renders yt-dlp field syntax: alternatives, |default and placeholders', () => {
    expect(derive.previewField('%(artist,creator,uploader)s', { uploader: 'U' })).toBe('U');
    expect(derive.previewField('%(series,playlist_title|Podcast)s', {})).toBe('Podcast');
    expect(derive.previewField('%(upload_date)s', {})).toBe('<upload_date>');
  });
});

describe('flag hints', () => {
  it('show what the current Settings value really adds, empty when nothing', () => {
    useYtDlpGui.setState({
      settings: { ...st().settings, access: { rate: '4M', frag: '4', retries: '10', sleep: 'None', agent: 'Default (yt-dlp)' } },
    });
    const hint = (id: string) => derive.deriveAccessFields(st()).find((f) => f.id === id)!.flagHint;
    expect(hint('rate')).toBe('-r 4M');
    expect(hint('frag')).toBe('-N 4');
    expect(hint('retries')).toBe('--retries 10 --fragment-retries 10');
    expect(hint('sleep')).toBe('');
    expect(hint('agent')).toBe('');
  });

  it('resolve "Use the default from Settings" in the Advanced Network tab', () => {
    useYtDlpGui.setState({ settings: { ...st().settings, access: { rate: '1M' } }, advTab: 'Network' });
    expect(derive.deriveAdvFields(st()).find((f) => f.id === 'rate')!.flagHint).toBe('-r 1M (from Settings)');
    st().setAdvField('Network', 'rate', '8M');
    expect(derive.deriveAdvFields(st()).find((f) => f.id === 'rate')!.flagHint).toBe('-r 8M');
    st().setAdvField('Network', 'cookies', 'None');
    expect(derive.deriveAdvFields(st()).find((f) => f.id === 'cookies')!.flagHint).toBe('');
  });
});

describe('Advanced field hints follow the built command', () => {
  const hint = (tab: AdvTab, id: string) => {
    st().setAdvTab(tab);
    return derive.deriveAdvFields(st()).find((f) => f.id === id)!.flagHint;
  };
  const argv = () => derive.deriveCommand(st()).built.argv;

  it('explain extract-audio gating in both directions', () => {
    st().pickPreset('music');
    expect(hint('Video', 'resolution')).toBe('not used while “Extract audio” is on');
    // Just -x: --audio-format/--audio-quality are the Codec/Quality fields' own.
    expect(hint('Audio', 'extract')).toBe('-x');
    st().pickPreset('video');
    expect(hint('Audio', 'audioCodec')).toBe('only used while “Extract audio” is on');
    expect(hint('Video', 'resolution')).toMatch(/^-S \S*res:1080/);
  });

  it('show a subtitle field only when the command really carries it', () => {
    st().pickPreset('music');
    const h = hint('Subs', 'subLangs');
    if (argv().includes('--sub-langs')) expect(h).toBe('--sub-langs en,en-orig');
    else expect(h).toMatch(/^only used while .*“Subtitles” chip/);
  });

  it('tie "Embed cover art" to the Cover art chip that decides it', () => {
    st().pickPreset('music'); // Cover art chip on
    st().setAdvTab('Audio');
    // Nothing to check once the chip is the only cover-art control.
    if (!derive.deriveAdvFields(st()).some((f) => f.id === 'coverArt')) return;
    expect(hint('Audio', 'coverArt')).toBe('already added by the “Cover art” chip');
    st().toggleExtra('cover');
    const h = hint('Audio', 'coverArt');
    if (argv().includes('--embed-thumbnail')) expect(h).toBe('--embed-thumbnail');
    else expect(h).toBe('set by the “Cover art” chip');
  });

  it('show the combined clip range', () => {
    st().setAdvField('Segments', 'clipStart', '0:10');
    expect(hint('Segments', 'clipStart')).toContain('--download-sections *0:10-inf');
    expect(hint('Segments', 'clipEnd')).toBe('');
  });

  it('cover the file switches, including what "off" adds', () => {
    st().setFileFlag('nooverwrite', true);
    expect(hint('Files', 'nooverwrite')).toBe('--no-overwrites --no-post-overwrites');
    expect(hint('Files', 'archive')).toBe('--download-archive ~/yt-dlp-gui/archive.txt');
    st().setFileFlag('nooverwrite', false);
    expect(hint('Files', 'nooverwrite')).toBe('--force-overwrites');
    const h = hint('Files', 'continueDl');
    if (argv().includes('-c')) expect(h).toBe('-c');
    else expect(h).toBe('only used while “Never overwrite a file” is on');
  });
});

describe('preset card chips', () => {
  it('come from the built command: no Video flags on an extracting preset, no audio codec on a video one, no Settings flags', () => {
    useYtDlpGui.setState({ settings: { ...st().settings, access: { rate: '4M' } } });
    const cards = derive.derivePresetCards(st());
    const all = (key: string) => {
      const c = cards.find((p) => p.key === key)!;
      return [...c.flags, ...c.moreFlags];
    };
    expect(all('music')).toContain('-x');
    expect(all('music').some((f) => f.startsWith('-S'))).toBe(false);
    // However the -S terms are grouped, the resolution ceiling is in one.
    expect(all('video').some((f) => f.startsWith('-S ') && f.includes('res:1080'))).toBe(true);
    expect(all('video').some((f) => f.startsWith('--audio-format'))).toBe(false);
    expect(all('video')).not.toContain('-r 4M');
  });
});

describe('throttling guard banner', () => {
  it('says "off" when nothing is spaced or restarted', () => {
    useYtDlpGui.setState({ settings: { ...st().settings, access: { sleep: 'None', throttle: 'Off', frag: '4' } } });
    expect(derive.deriveThrottleGuard(st())).toMatchObject({ state: 'off' });
  });
  it('names the actual values when on', () => {
    useYtDlpGui.setState({ settings: { ...st().settings, access: { sleep: '10s', throttle: '500K', frag: '8' } } });
    const g = derive.deriveThrottleGuard(st());
    expect(g.state).toBe('on');
    expect(g.text).toContain('10s');
    expect(g.text).toContain('500K');
    expect(g.text).toContain('8 fragments');
  });
});

describe('yt-dlp.conf ownership', () => {
  it('tells a yt-dlp-gui-maintained file from the user\'s own', () => {
    useYtDlpGui.setState({ confText: '# generated by yt-dlp-gui — kept in sync\n-o x' });
    expect(derive.deriveConfStatus(st()).kind).toBe('managed');
    useYtDlpGui.setState({ confText: '--embed-chapters\n' });
    expect(derive.deriveConfStatus(st()).kind).toBe('user');
  });

  it("doesn't claim an empty read means the file is missing", () => {
    useYtDlpGui.setState({ confText: '' });
    expect(derive.deriveConfStatus(st())).toMatchObject({ kind: 'none', label: 'empty or not written yet' });
  });
});

describe('fetchMeta', () => {
  it('drops a slow probe whose url is no longer in the field', async () => {
    let finishA!: (r: ProbeResponse) => void;
    api.probeUrl.mockImplementation((url: string) =>
      url.includes('PL1') ? new Promise((r) => (finishA = r)) : Promise.resolve({ ok: true, meta: single() }),
    );
    st().setUrl('https://www.youtube.com/playlist?list=PL1');
    const a = st().fetchMeta();
    st().setUrl('https://www.youtube.com/watch?v=abc');
    await st().fetchMeta();
    finishA({ ok: true, meta: playlist() });
    await a;
    expect(st().resolved?.kind).toBe('single');
    expect(st().resolving).toBe(false);
  });

  it('stops "Fetching…" when the field is edited mid-probe', async () => {
    let finish!: (r: ProbeResponse) => void;
    api.probeUrl.mockImplementation(() => new Promise((r) => (finish = r)));
    st().setUrl('https://a.example/x');
    const p = st().fetchMeta();
    st().setUrl('https://b.example/y');
    expect(st().resolving).toBe(false);
    finish({ ok: true, meta: single() });
    await p;
    expect(st().resolved).toBeNull();
  });
});

describe('enqueue', () => {
  it('queues the probed url and starts the next download from the preset again', async () => {
    st().pickPreset('music');
    st().toggleExtra('lyrics');
    useYtDlpGui.setState({ resolved: single(), url: 'https://edited.example/other' });
    await st().enqueue();
    const payload = api.startDownload.mock.calls[0][0] as { spec: { url: string; extras: Record<string, boolean> } };
    expect(payload.spec.url).toBe('https://www.youtube.com/watch?v=abc');
    expect(payload.spec.extras.lyrics).toBe(true);
    expect(st().draft.extras.lyrics).toBe(false);
  });
});

describe('Advanced modal', () => {
  it('Cancel also restores the file-handling switches flipped in its Files tab', () => {
    st().openAdv();
    st().setFileFlag('archive', false);
    st().setAdvField('Segments', 'clipStart', '0:10');
    st().cancelAdv();
    expect(st().settings.fileFlags.archive).toBe(true);
    expect(st().draft.advanced.Segments.clipStart).toBe('');
  });

  it('Apply keeps the change for this download without touching the preset', () => {
    st().pickPreset('video');
    st().openAdv();
    st().setAdvField('Segments', 'clipStart', '0:10');
    st().applyAdv();
    expect(st().advOpen).toBe(false);
    expect(st().draft.advanced.Segments.clipStart).toBe('0:10');
    expect(st().presets.find((p) => p.key === 'video')!.advanced.Segments.clipStart).toBe('');
  });
});

describe('presets', () => {
  it('deleting asks first, and a deleted built-in can be restored', async () => {
    const del = st().deletePreset('podcast');
    expect(st().confirmDialog?.danger).toBe(true);
    st().resolveConfirm(false);
    await del;
    expect(st().presets.some((p) => p.key === 'podcast')).toBe(true);

    const del2 = st().deletePreset('podcast');
    st().resolveConfirm(true);
    await del2;
    expect(st().presets.some((p) => p.key === 'podcast')).toBe(false);
    expect(derive.missingBuiltinPresets(st()).map((p) => p.key)).toEqual(['podcast']);
    st().restoreBuiltinPresets();
    expect(st().presets.some((p) => p.key === 'podcast')).toBe(true);
  });
});

describe('paste button', () => {
  it('fetches the first line of the clipboard', async () => {
    vi.stubGlobal('navigator', { clipboard: { readText: async () => '\n  https://www.youtube.com/watch?v=abc \nsecond' } });
    api.probeUrl.mockResolvedValue({ ok: true, meta: single() });
    await st().pasteFromClipboard();
    expect(st().url).toBe('https://www.youtube.com/watch?v=abc');
    expect(api.probeUrl).toHaveBeenCalledWith('https://www.youtube.com/watch?v=abc', expect.anything());
  });
});
