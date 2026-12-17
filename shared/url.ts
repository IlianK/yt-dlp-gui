// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

/** YouTube's personalized "Mix"/Radio queue (list=RD…), only for an informational UI note; it downloads
 *  like any playlist. RDCLAK… ids are YouTube Music's static album/curated playlists, not a Mix. */
export function isMixRadioUrl(url: string): boolean {
  return /[?&]list=RD(?!CLAK)/.test(url || '');
}

export function isPlaylistUrl(url: string): boolean {
  return /[?&]list=|\/playlist(\?|$|\/)|\/channel\/|\/@[\w.-]+([/?#]|$)|\/c\/|\/user\/|soundcloud\.com\/[^/?#]+\/sets\/|bandcamp\.com\/album\//.test(url || '');
}

/** Strips list/index/start_radio off a watch link that has its own video id (v= or youtu.be/ID), leaving
 *  just that video. A bare playlist/channel link comes back unchanged. */
export function stripPlaylistParams(url: string): string {
  try {
    const u = new URL(url);
    const shortLink = u.hostname === 'youtu.be' && u.pathname.length > 1;
    if (!u.searchParams.has('v') && !shortLink) return url;
    // Nothing to strip: hand back the input as-is, not a re-serialized copy.
    if (!['list', 'index', 'start_radio'].some((p) => u.searchParams.has(p))) return url;
    u.searchParams.delete('list');
    u.searchParams.delete('index');
    u.searchParams.delete('start_radio');
    return u.toString();
  } catch {
    return url;
  }
}
