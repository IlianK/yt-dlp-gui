// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { THIRD_PARTY, isThirdPartySource } from '../shared/thirdParty';

const root = path.resolve(__dirname, '..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

describe('third-party notices', () => {
  it('ships each library its current license, word for word', () => {
    // When a dependency update changes its LICENSE, copy the new one into src/licenses/.
    expect(read('src/licenses/electron.txt')).toBe(read('node_modules/electron/LICENSE'));
    expect(read('src/licenses/react.txt')).toBe(read('node_modules/react/LICENSE'));
    expect(read('src/licenses/react.txt')).toBe(read('node_modules/react-dom/LICENSE'));
    expect(read('src/licenses/zustand.txt')).toBe(read('node_modules/zustand/LICENSE'));
    expect(read('src/licenses/phosphor-icons.txt')).toBe(read('node_modules/@phosphor-icons/web/LICENSE'));
    expect(read('src/assets/fonts/OFL.txt')).toContain('Copyright 2016 The Inter Project Authors');
    expect(existsSync(path.join(root, 'node_modules/electron/dist/LICENSES.chromium.html'))).toBe(true);
  });

  it('lists every runtime dependency', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
    const named: Record<string, string> = { react: 'React, React DOM', 'react-dom': 'React, React DOM', zustand: 'Zustand', '@phosphor-icons/web': 'Phosphor Icons' };
    for (const dep of Object.keys(pkg.dependencies)) {
      expect(named[dep], `${dep} is new: add it to shared/thirdParty.ts and here`).toBeDefined();
      expect(THIRD_PARTY.some((c) => c.name === named[dep])).toBe(true);
    }
  });

  it('only opens the listed project pages', () => {
    for (const c of THIRD_PARTY) expect(isThirdPartySource(c.source)).toBe(true);
    expect(isThirdPartySource('https://example.com')).toBe(false);
    expect(isThirdPartySource('file:///etc/passwd')).toBe(false);
  });

  it('shows the package version in Settings', async () => {
    const { APP_VERSION } = await import('../shared/defaults');
    expect(APP_VERSION).toBe((JSON.parse(read('package.json')) as { version: string }).version);
  });

  it('loads nothing from Google at runtime', () => {
    for (const f of ['src/index.html', 'src/styles/nocturne.css', 'src/styles/app.css']) {
      expect(read(f)).not.toMatch(/googleapis|gstatic/);
    }
    expect(read('electron/main.ts')).toContain('spellcheck: false');
  });
});
