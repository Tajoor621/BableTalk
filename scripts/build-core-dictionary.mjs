#!/usr/bin/env node
// Builds the BableTalk core Persian and Arabic dictionary packs from scripts/core-lexicon.tsv.
// These are authored drafts, not Wiktionary extracts, so they carry no Kaikki attribution.
// "--check" fails when the committed packs are out of date. The packs merge with the Kaikki
// packs through web/dictionaries/core-manifest.json (see web/dictionary.mjs).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE = path.join(ROOT, 'scripts/core-lexicon.tsv');
export const OUT = path.join(ROOT, 'web/dictionaries');
export const MANIFEST = 'core-manifest.json';
// Language codes match the translator's codes. Columns match the TSV header.
export const PACKS = {
  fa: { column: 'fas', file: 'core-fa-01.json' },
  ar: { column: 'ara', file: 'core-ar-01.json' },
};
// Same part-of-speech codes as the Kaikki packs, so cross-language matches compare like with like.
export const POS = ['noun', 'verb', 'adj', 'adv', 'pron', 'num', 'prep', 'conj', 'intj'];
const HEADER = ['english', 'pos', 'fas', 'ara'];
const ARABIC_SCRIPT = /^[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\s\u200C\u200D.،؟!-]+$/u;
const ENGLISH = /^[A-Za-z][A-Za-z '-]*$/;

export function parse(text) {
  const lines = text.split(/\r?\n/).filter(line => line.trim());
  const [header, ...body] = lines;
  if (header.split('|').join('|') !== HEADER.join('|')) throw new Error(`lexicon header must be: ${HEADER.join('|')}`);
  return body.map((line, index) => {
    const cells = line.split('|');
    if (cells.length !== HEADER.length) throw new Error(`line ${index + 2}: expected ${HEADER.length} columns`);
    return { line: index + 2, ...Object.fromEntries(HEADER.map((name, i) => [name, cells[i].trim()])) };
  });
}

export function validate(rows) {
  const errors = [];
  const seen = new Set();
  for (const row of rows) {
    const where = `line ${row.line} (${row.english || '?'})`;
    if (!ENGLISH.test(row.english)) errors.push(`${where}: English gloss must use Latin letters`);
    if (!POS.includes(row.pos)) errors.push(`${where}: pos must be one of ${POS.join(', ')}`);
    for (const { column } of Object.values(PACKS)) {
      const word = row[column];
      if (!word) errors.push(`${where}: missing ${column}`);
      else if (!ARABIC_SCRIPT.test(word)) errors.push(`${where}: ${column} must use Arabic script only`);
    }
    const key = `${row.english}|${row.pos}|${row.fas}|${row.ara}`;
    if (seen.has(key)) errors.push(`${where}: duplicate row`);
    seen.add(key);
  }
  return errors;
}

const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function build(rows, sourceText) {
  const files = {};
  const manifest = {};
  for (const [lang, { column, file }] of Object.entries(PACKS)) {
    const groups = new Map();
    for (const row of rows) {
      const word = row[column];
      const key = `${word}\u0000${row.pos}`;
      if (!groups.has(key)) groups.set(key, { word, pos: row.pos, glosses: new Set() });
      groups.get(key).glosses.add(row.english.toLowerCase());
    }
    const data = [...groups.values()]
      .sort((a, b) => byText(a.word, b.word) || byText(a.pos, b.pos))
      .map(group => [group.word, group.pos, [...group.glosses].sort((x, y) => x.length - y.length || byText(x, y)).slice(0, 6)]);
    files[file] = JSON.stringify(data) + '\n';
    manifest[lang] = {
      source: 'scripts/core-lexicon.tsv',
      sourceSha256: crypto.createHash('sha256').update(sourceText, 'utf8').digest('hex'),
      license: 'BableTalk-authored draft; owner licence decision pending',
      status: 'draft',
      entries: data.length,
      files: [file],
    };
  }
  files[MANIFEST] = JSON.stringify(manifest, null, 2) + '\n';
  return files;
}

function main(argv) {
  const sourceText = fs.readFileSync(SOURCE, 'utf8');
  const rows = parse(sourceText);
  const errors = validate(rows);
  if (errors.length) {
    for (const error of errors) console.error(`error: ${error}`);
    return 1;
  }
  const files = build(rows, sourceText);
  if (argv.includes('--check')) {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(OUT, name);
      const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (current !== content) {
        console.error(`error: ${name} is out of date. Run: npm run dictionary:core-build`);
        return 1;
      }
    }
    console.log(`core dictionary ok: ${rows.length} source rows`);
    return 0;
  }
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(OUT, name), content, 'utf8');
  console.log(`built core packs from ${rows.length} source rows`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
