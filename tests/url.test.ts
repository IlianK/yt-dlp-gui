// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { isMixRadioUrl, isPlaylistUrl, stripPlaylistParams } from '@shared/url';

describe('isMixRadioUrl', () => {
  it('recognises a Mix/Radio queue by its RD-prefixed list id', () => {
    expect(isMixRadioUrl('https://www.youtube.com/watch?v=esND3vpikGs&list=RDesND3vpikGs&index=1')).toBe(true);
    expect(isMixRadioUrl('https://www.youtube.com/watch?v=esND3vpikGs&list=RDesND3vpikGs')).toBe(true);
  });

  it('does not flag a real playlist, an auto-generated album, or a plain video', () => {
    expect(isMixRadioUrl('https://www.youtube.com/playlist?list=PLabc123')).toBe(false);
    expect(isMixRadioUrl('https://www.youtube.com/watch?v=FjT7T8rY8V8&list=OLAK5uy_n-SVoFPvzgs_DuOo77gnr51nebbL7udiM')).toBe(false);
    expect(isMixRadioUrl('https://www.youtube.com/watch?v=esND3vpikGs')).toBe(false);
  });

  it('does not flag a YouTube Music RDCLAK playlist, which is fixed, not a personal Mix', () => {
    expect(isMixRadioUrl('https://music.youtube.com/playlist?list=RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs')).toBe(false);
  });
});

describe('isPlaylistUrl', () => {
  it('treats a Mix/Radio link as a playlist too, same as any other list= link — it resolves as a real list most of the time, so it is not forced to a single video', () => {
    expect(isPlaylistUrl('https://www.youtube.com/watch?v=esND3vpikGs&list=RDesND3vpikGs&index=1')).toBe(true);
  });

  it('still treats a real playlist, an album, and a channel as playlists', () => {
    expect(isPlaylistUrl('https://www.youtube.com/playlist?list=PLabc123')).toBe(true);
    expect(isPlaylistUrl('https://www.youtube.com/watch?v=FjT7T8rY8V8&list=OLAK5uy_n-SVoFPvzgs_DuOo77gnr51nebbL7udiM')).toBe(true);
    expect(isPlaylistUrl('https://www.youtube.com/channel/UCwZm7l-xJ4q53D8MunJPyHw')).toBe(true);
  });

  it('a plain single-video link is neither', () => {
    expect(isPlaylistUrl('https://www.youtube.com/watch?v=esND3vpikGs')).toBe(false);
    expect(isPlaylistUrl('https://soundcloud.com/someone/a-track')).toBe(false);
    expect(isPlaylistUrl('https://someone.bandcamp.com/track/a-track')).toBe(false);
  });

  it('recognises a shared @handle link, a SoundCloud set and a Bandcamp album', () => {
    expect(isPlaylistUrl('https://youtube.com/@handle?si=abcdef')).toBe(true);
    expect(isPlaylistUrl('https://www.youtube.com/@handle')).toBe(true);
    expect(isPlaylistUrl('https://soundcloud.com/someone/sets/an-album')).toBe(true);
    expect(isPlaylistUrl('https://someone.bandcamp.com/album/an-album')).toBe(true);
  });
});

describe('stripPlaylistParams', () => {
  it('drops list/index/start_radio, keeping just the video — the batch-import "keep the line but only grab the one video" option', () => {
    const out = stripPlaylistParams('https://www.youtube.com/watch?v=esND3vpikGs&list=RDesND3vpikGs&index=3&start_radio=1');
    const u = new URL(out);
    expect(u.searchParams.get('v')).toBe('esND3vpikGs');
    expect(u.searchParams.has('list')).toBe(false);
    expect(u.searchParams.has('index')).toBe(false);
    expect(u.searchParams.has('start_radio')).toBe(false);
  });

  it('leaves a bare playlist/channel link untouched — there is no single video in it to fall back to', () => {
    expect(stripPlaylistParams('https://www.youtube.com/playlist?list=PLabc123')).toBe('https://www.youtube.com/playlist?list=PLabc123');
    expect(stripPlaylistParams('https://www.youtube.com/channel/UCwZm7l-xJ4q53D8MunJPyHw')).toBe('https://www.youtube.com/channel/UCwZm7l-xJ4q53D8MunJPyHw');
  });

  it('strips a youtu.be short link down to its video too', () => {
    expect(stripPlaylistParams('https://youtu.be/esND3vpikGs?list=PLabc123&index=2')).toBe('https://youtu.be/esND3vpikGs');
  });

  it('hands back a link with nothing to strip exactly as given', () => {
    expect(stripPlaylistParams('https://youtu.be/esND3vpikGs?si=xyz')).toBe('https://youtu.be/esND3vpikGs?si=xyz');
    expect(stripPlaylistParams('https://www.youtube.com/watch?v=esND3vpikGs')).toBe('https://www.youtube.com/watch?v=esND3vpikGs');
  });

  it('leaves an unparseable string alone rather than throwing', () => {
    expect(stripPlaylistParams('not a url')).toBe('not a url');
  });
});
