// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

// Run by `npm version` (the "version" script) after it bumps package.json and before it commits:
// copies the new version into shared/defaults.ts, which the app shows in Settings.
import { readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const file = 'shared/defaults.ts';
const src = readFileSync(file, 'utf8');
const next = src.replace(/export const APP_VERSION = '[^']*';/, `export const APP_VERSION = '${version}';`);
if (next === src && !src.includes(`APP_VERSION = '${version}'`)) throw new Error(`APP_VERSION not found in ${file}`);
writeFileSync(file, next);
