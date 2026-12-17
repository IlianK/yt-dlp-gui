// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import type { AccessState } from '@shared/types';
import { describe, expect, it } from 'vitest';
import { lookupArgs } from '@shared/lookupArgs';
import { ACCESS_FIELDS, ADV_FIELDS, defaultFieldState, UA } from '@shared/fields';

describe('lookupArgs', () => {
  it('passes the Settings access values a lookup needs to reach the same content a download would', () => {
    const args = lookupArgs({
      ...defaultFieldState(ACCESS_FIELDS),
      cookies: 'From Firefox',
      auth: '.netrc file',
      agent: 'Chrome on macOS',
      geo: 'DE',
      proxy: '  socks5://127.0.0.1:9050 ',
      ipv: 'Force IPv4',
      client: 'tv',
      sleep: '10s',
    });
    expect(args).toEqual([
      '--cookies-from-browser', 'firefox',
      '--netrc',
      '--user-agent', UA.chromeMac,
      '--geo-bypass-country', 'DE',
      '--proxy', 'socks5://127.0.0.1:9050',
      '-4',
      '--extractor-args', 'youtube:player_client=tv',
      '--sleep-requests', '10',
    ]);
  });

  it('leaves out download-only settings (rate limit, throttle guard, fragments, retries)', () => {
    const args = lookupArgs({ ...defaultFieldState(ACCESS_FIELDS), rate: '1M', throttle: '500K', frag: '16', retries: 'Infinite', sleep: 'None' });
    expect(args).toEqual([]);
  });

  it('falls back to the field default for a missing or unknown value, like the download command does', () => {
    expect(lookupArgs({})).toEqual(['--sleep-requests', '1.5']);
    expect(lookupArgs({ cookies: 'From Netscape' as string, sleep: 'None' })).toEqual([]);
  });
});

describe('lookupArgs with per-download network values', () => {
  it('lets a per-download cookie and proxy choice win over Settings, and falls back where they inherit', () => {
    const access = defaultFieldState(ACCESS_FIELDS) as AccessState;
    const network = { ...defaultFieldState(ADV_FIELDS.Network), cookies: 'From Firefox', proxy: 'socks5://127.0.0.1:9050' };
    const args = lookupArgs(access, network);
    expect(args.join(' ')).toContain('--cookies-from-browser firefox');
    expect(args.join(' ')).toContain('--proxy socks5://127.0.0.1:9050');
    expect(lookupArgs(access, defaultFieldState(ADV_FIELDS.Network))).toEqual(lookupArgs(access));
  });
});
