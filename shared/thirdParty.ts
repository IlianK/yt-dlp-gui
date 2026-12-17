// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

// The open-source software inside the desktop package, shown under Settings → About → Open-source licenses.
// yt-dlp and ffmpeg aren't here: the app runs the copies installed on the system and bundles neither.

/** 'chromium' is the notices file electron-builder ships next to the executable; the rest live in src/licenses/. */
export type LicenseText = 'electron' | 'react' | 'zustand' | 'phosphor-icons' | 'inter' | 'chromium';

export interface ThirdPartyComponent {
  name: string;
  role: string;
  license: string;
  source: string;
  text: LicenseText;
}

export const THIRD_PARTY: ThirdPartyComponent[] = [
  { name: 'Electron', role: 'the app shell', license: 'MIT', source: 'https://github.com/electron/electron', text: 'electron' },
  {
    name: 'Chromium and Node.js',
    role: 'inside Electron: draws the window and runs the app',
    license: 'BSD-3-Clause, MIT and the licenses of their own components',
    source: 'https://www.chromium.org/chromium-projects/',
    text: 'chromium',
  },
  { name: 'React, React DOM', role: 'user interface', license: 'MIT', source: 'https://github.com/facebook/react', text: 'react' },
  { name: 'Zustand', role: 'app state', license: 'MIT', source: 'https://github.com/pmndrs/zustand', text: 'zustand' },
  { name: 'Phosphor Icons', role: 'icons', license: 'MIT', source: 'https://github.com/phosphor-icons/web', text: 'phosphor-icons' },
  { name: 'Inter', role: 'typeface', license: 'SIL Open Font License 1.1', source: 'https://github.com/rsms/inter', text: 'inter' },
];

/** Main opens only these pages, so the renderer can't hand it an arbitrary URL. */
export const isThirdPartySource = (url: string) => THIRD_PARTY.some((c) => c.source === url);
