// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { formatBytes, formatCount, formatDuration, formatUploadDate, parseEtaSeconds, parseHumanRate } from '@shared/format';

describe('format helpers', () => {
  it('formatBytes scales units', () => {
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(0)).toBe('—');
  });

  it('formatDuration handles minutes and hours', () => {
    expect(formatDuration(75)).toBe('1:15');
    expect(formatDuration(3661)).toBe('1:01:01');
  });

  it('formatCount abbreviates views', () => {
    expect(formatCount(38_000_000)).toBe('38M views');
    expect(formatCount(1_200)).toBe('1.2K views');
    expect(formatCount(50)).toBe('50 views');
  });

  it('formatUploadDate turns yyyymmdd into "Mon YYYY"', () => {
    expect(formatUploadDate('20071015')).toBe('Oct 2007');
    expect(formatUploadDate(undefined)).toBe('—');
  });

  it('parseHumanRate reads yt-dlp\'s own unit strings', () => {
    expect(parseHumanRate('1.20MiB/s')).toBeCloseTo(1.2, 2);
    expect(parseHumanRate('812.00KiB/s')).toBeCloseTo(0.793, 2);
    expect(parseHumanRate(undefined)).toBe(0);
  });

  it('parseEtaSeconds reads mm:ss and h:mm:ss', () => {
    expect(parseEtaSeconds('00:07')).toBe(7);
    expect(parseEtaSeconds('01:02:03')).toBe(3723);
    expect(parseEtaSeconds('Unknown')).toBe(0);
  });
});
