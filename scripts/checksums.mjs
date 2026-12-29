// Copyright (C) 2026 ilian
// SPDX-License-Identifier: GPL-3.0-or-later

// Run at the end of `npm run package`: writes release/SHA256SUMS for the packages of the current version only,
// so the checksum file always matches the binaries built with it. Upload it together with them.
import { createHash } from 'node:crypto';
import { createReadStream, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dir = 'release';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const isPackage = (name) =>
  (name.includes(`-${version}.`) || name.includes(`_${version}_`)) &&
  !/\.(blockmap|yml|yaml)$/.test(name) &&
  statSync(path.join(dir, name)).isFile();

const files = readdirSync(dir).filter(isPackage).sort();
if (files.length === 0) throw new Error(`No ${version} packages in ${dir}/`);

const sha256 = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file).on('data', (d) => hash.update(d)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
  });

const lines = [];
for (const name of files) lines.push(`${await sha256(path.join(dir, name))}  ${name}`);
writeFileSync(path.join(dir, 'SHA256SUMS'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
