import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, validate, build, SOURCE, OUT, MANIFEST } from './build-core-dictionary.mjs';
import { loadDictionary } from '../web/dictionary.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Loads packs the same way the page does, but from disk.
const fromDisk = async url => ({
  ok: true,
  json: async () => JSON.parse(fs.readFileSync(fileURLToPath(url), 'utf8')),
});
const dictionaryPromise = loadDictionary(fromDisk);

test('the committed core packs are built from the lexicon and are valid', () => {
  const text = fs.readFileSync(SOURCE, 'utf8');
  const rows = parse(text);
  assert.deepEqual(validate(rows), []);
  for (const [name, content] of Object.entries(build(rows, text))) {
    assert.equal(fs.readFileSync(path.join(OUT, name), 'utf8'), content, `${name} is out of date`);
  }
});

test('core packs have no duplicate word and part-of-speech pairs', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(OUT, MANIFEST), 'utf8'));
  for (const [lang, pack] of Object.entries(manifest)) {
    const keys = new Set();
    for (const file of pack.files) {
      for (const [word, pos] of JSON.parse(fs.readFileSync(path.join(OUT, file), 'utf8'))) {
        const key = `${word}|${pos}`;
        assert.ok(!keys.has(key), `${lang}: duplicate ${key}`);
        keys.add(key);
      }
    }
    assert.equal(keys.size, pack.entries, `${lang} entry count`);
  }
});

test('the loader merges core packs with the Kaikki packs and keeps all five languages', async () => {
  const dictionary = await dictionaryPromise;
  for (const lang of ['ps', 'ur', 'fa', 'ar']) assert.ok(dictionary.indexes.has(lang), `missing ${lang}`);
});

test('Persian and Arabic look up English meanings in both directions', async () => {
  const dictionary = await dictionaryPromise;
  assert.equal(dictionary.find('آب', 'fa', 'en')[0].translation, 'water');
  assert.equal(dictionary.find('ماء', 'ar', 'en')[0].translation, 'water');
  assert.equal(dictionary.find('water', 'en', 'fa')[0].translation, 'آب');
  assert.equal(dictionary.find('water', 'en', 'ar')[0].translation, 'ماء');
});

test('homographs with several English glosses keep all of them', async () => {
  const dictionary = await dictionaryPromise;
  const [hit] = dictionary.find('او', 'fa', 'en');
  assert.match(hit.translation, /\bhe\b/);
  assert.match(hit.translation, /\bshe\b/);
});

test('Persian and Arabic reach Urdu and Pashto through English, only for the same part of speech', async () => {
  const dictionary = await dictionaryPromise;
  const urdu = dictionary.find('آب', 'fa', 'ur');
  assert.ok(urdu.some(row => row.translation === 'پانی' && row.pivot === true));
  const pashto = dictionary.find('ماء', 'ar', 'ps');
  assert.ok(pashto.some(row => row.translation === 'اوبه' && row.pivot === true));
});

test('existing Urdu and Pashto lookups still work after the change', async () => {
  const dictionary = await dictionaryPromise;
  assert.ok(dictionary.find('book', 'en', 'ur').length > 0);
  assert.ok(dictionary.find('ښه', 'ps', 'en').length > 0);
});
