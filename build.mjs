// build.mjs — Assemble src/*.js -> bikepoints.user.js (zéro dépendance)
import { readFileSync, writeFileSync } from 'node:fs';

const MODULES = [
  'src/config.js',
  'src/geo.js',
  'src/storage.js',
  'src/data.js',
  'src/map.js',
  'src/ui.js'
];

const header = readFileSync('src/header.js', 'utf8').trimEnd();
const body = MODULES.map((file) => {
  const code = readFileSync(file, 'utf8').trimEnd();
  return `\n  // ---- ${file} ----\n${code.split('\n').map((l) => (l ? `  ${l}` : '')).join('\n')}`;
}).join('\n');

const out = `${header}\n\n(function () {\n  'use strict';\n\n  const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;\n${body}\n})();\n`;
writeFileSync('bikepoints.user.js', out, 'utf8');
console.log(`OK : bikepoints.user.js généré (${out.split('\n').length} lignes)`);