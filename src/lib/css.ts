// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CSSProperties } from 'react';

/** Sidebar.tsx's width; CommandDrawer.tsx uses it as its `left` offset to sit beside the sidebar. */
export const SIDEBAR_WIDTH = 204;

/** TitleBar.tsx's height. Overlays start below it: on Linux/Windows the bar
 *  is the only window chrome, and a dialog must not cover its close button. */
export const TITLEBAR_HEIGHT = 42;

/** The dimmed backdrop every dialog sits on (z-index differs per dialog). */
export const OVERLAY_INSET = `inset: ${TITLEBAR_HEIGHT}px 0 0 0`;

/** Turns a CSS declaration string (`"padding: 13px; display: flex"`) into a React style object.
 *  Custom properties (`--color-accent`) pass through as-is; everything else is camelCased. */
export function s(css: string | undefined | null): CSSProperties {
  const out: Record<string, string> = {};
  if (!css) return out as CSSProperties;
  for (const decl of css.split(';')) {
    const i = decl.indexOf(':');
    if (i < 0) continue;
    const prop = decl.slice(0, i).trim();
    const value = decl.slice(i + 1).trim();
    if (!prop || !value) continue;
    const key = prop.startsWith('--') ? prop : prop.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    out[key] = value;
  }
  return out as CSSProperties;
}

/** Merges any number of style sources (strings via `s()`, plain objects, or
 *  falsy values to skip) into one style object, later sources winning. */
export function cx(...parts: (CSSProperties | string | false | null | undefined)[]): CSSProperties {
  const out: CSSProperties = {};
  for (const p of parts) {
    if (!p) continue;
    Object.assign(out, typeof p === 'string' ? s(p) : p);
  }
  return out;
}
