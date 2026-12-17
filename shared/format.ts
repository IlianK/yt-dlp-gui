// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

export function formatBytes(n: number): string {
  if (!n || n <= 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const mm = h ? String(m).padStart(2, '0') : String(m);
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatCount(n: number): string {
  if (!n || n <= 0) return '0 views';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M views`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K views`;
  return `${n} views`;
}

export function formatUploadDate(yyyymmdd: string | undefined): string {
  if (!yyyymmdd || yyyymmdd.length !== 8) return '—';
  const y = yyyymmdd.slice(0, 4);
  const m = Number(yyyymmdd.slice(4, 6)) - 1;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[m] ?? '?'} ${y}`;
}

/** Parses yt-dlp's own human-readable size/speed strings ("4.10MiB",
 *  "812.00KiB/s") back into a plain MB/s or MB number. */
export function parseHumanRate(s: string | undefined): number {
  if (!s) return 0;
  const m = /^([\d.]+)\s*([KMGT]?i?B)/.exec(s.trim());
  if (!m) return 0;
  const val = parseFloat(m[1]);
  const unit = m[2].toUpperCase();
  if (unit.startsWith('K')) return val / 1024;
  if (unit.startsWith('G')) return val * 1024;
  if (unit.startsWith('T')) return val * 1024 * 1024;
  if (unit.startsWith('M')) return val;
  return val / (1024 * 1024);
}

export function parseEtaSeconds(s: string | undefined): number {
  if (!s || s === 'Unknown') return 0;
  const parts = s.split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  return parts.reduce((acc, v) => acc * 60 + v, 0);
}
