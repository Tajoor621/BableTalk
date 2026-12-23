import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FILES, sync, check, exportCsv, parseCsv, applyReview, formatRows } from './language-review.mjs';

const TODAY = '2026-12-23';
const sample = () => [
  { category: 'Greetings', eng: 'Hello', urd: 'ہیلو', pus: 'سلام' },
  { category: 'Time', eng: 'Tomorrow', urd: 'کل', pus: 'سبا', cmn: '明天' },
];
const sources = {
  schema: 1,
  sources: [
    { id: 'ptv-news-urdu', name: 'PTV', url: 'https://www.ptv.com.pk/ptvNews', languages: ['urd'], role: 'primary', scope: 'x', checked: TODAY, availability: 'unverified' },
    { id: 'bbc-pashto', name: 'BBC', url: 'https://www.bbc.com/pashto', languages: ['pus'], role: 'primary', scope: 'x', checked: TODAY, availability: 'active' },
    { id: 'bbc-news-english', name: 'BBC', url: 'https://www.bbc.com/news', languages: ['eng'], role: 'meaning', scope: 'x', checked: TODAY, availability: 'active' },
    { id: 'cn-care-labels', name: 'CN', url: null, languages: ['cmn'], role: 'primary', scope: 'x', checked: TODAY, availability: 'unverified' },
  ],
};
const fresh = () => {
  const rows = sample();
  const ledger = { schema: 1, entries: {} };
  sync({ rows, ledger });
  return { rows, ledger };
};
const approveAll = (rows, ledger) => {
  for (const row of rows) for (const lang of ['urd', 'pus', 'cmn']) {
    if (!row[lang]) continue;
    const src = lang === 'pus' ? 'bbc-pashto' : lang === 'cmn' ? 'cn-care-labels' : 'ptv-news-urdu';
    Object.assign(ledger.entries[row.eng][lang], { status: 'reviewed', reviewer: 'Reviewer', reviewed: TODAY, sources: [src] });
  }
};

test('sync creates draft records for every translation, and drafts pass the normal check', () => {
  const { rows, ledger } = fresh();
  const result = check({ rows, ledger, sources, today: TODAY });
  assert.deepEqual(result.errors, []);
  assert.equal(result.counts.total, 5);
  assert.equal(result.counts.draft, 5);
});

test('editing a phrase fails the check until sync runs, and keeps the reviewer history', () => {
  const { rows, ledger } = fresh();
  approveAll(rows, ledger);
  rows[0].urd = 'ہیلو جی';
  assert.ok(check({ rows, ledger, sources, today: TODAY }).errors.some(e => e.includes('text changed')));
  const result = sync({ rows, ledger });
  assert.equal(result.changed, 1);
  const rec = ledger.entries.Hello.urd;
  assert.equal(rec.status, 'needs-review');
  assert.equal(rec.reviewer, null);
  assert.equal(rec.previousReviewer, 'Reviewer');
  assert.deepEqual(check({ rows, ledger, sources, today: TODAY }).errors, []);
});

test('a reviewed record needs a reviewer, a date and a known source', () => {
  const { rows, ledger } = fresh();
  Object.assign(ledger.entries.Hello.urd, { status: 'reviewed', reviewer: '', reviewed: 'yesterday', sources: ['nope'] });
  const errors = check({ rows, ledger, sources, today: TODAY }).errors.join('\n');
  assert.match(errors, /without a reviewer name/);
  assert.match(errors, /YYYY-MM-DD date/);
  assert.match(errors, /unknown source nope/);
});

test('the release gate rejects any unreviewed translation and passes when all are reviewed', () => {
  const { rows, ledger } = fresh();
  assert.ok(check({ rows, ledger, sources, today: TODAY, release: true }).errors.some(e => e.startsWith('release:')));
  approveAll(rows, ledger);
  assert.deepEqual(check({ rows, ledger, sources, today: TODAY, release: true }).errors, []);
});

test('removed phrases leave orphan records until sync --prune removes them', () => {
  const { rows, ledger } = fresh();
  rows.pop();
  assert.ok(check({ rows, ledger, sources, today: TODAY }).errors.some(e => e.includes('orphan')));
  const result = sync({ rows, ledger, prune: true });
  assert.equal(result.orphans.length, 3);
  assert.deepEqual(check({ rows, ledger, sources, today: TODAY }).errors, []);
});

test('export lists pending translations, and import records approvals and corrections in memory', () => {
  const { rows, ledger } = fresh();
  const parsed = parseCsv(exportCsv({ rows, ledger }));
  assert.equal(parsed.length, 5);
  const decisions = parsed.map(p => ({ ...p }));
  decisions[0] = { ...decisions[0], decision: 'approve', reviewer: 'Reviewer A', sources_used: 'ptv-news-urdu;bbc-news-english' };
  const i = decisions.findIndex(d => d.eng === 'Hello' && d.lang === 'pus');
  decisions[i] = { ...decisions[i], decision: 'correct', reviewer: 'Reviewer B', sources_used: 'bbc-pashto', corrected_text: 'سلام ور', notes: 'greeting form' };
  const result = applyReview({ rows, ledger, sources, decisions, today: TODAY });
  assert.deepEqual(result.problems, []);
  assert.equal(result.applied, 2);
  assert.equal(rows[0].pus, 'سلام ور');
  assert.equal(ledger.entries.Hello.pus.status, 'reviewed');
  assert.equal(ledger.entries.Hello.urd.status, 'reviewed');
  assert.equal(check({ rows, ledger, sources, today: TODAY }).counts.draft, 3);
});

test('import changes nothing when any decision is invalid', () => {
  const { rows, ledger } = fresh();
  const before = JSON.stringify(rows);
  const result = applyReview({
    rows, ledger, sources,
    decisions: [{ eng: 'Hello', lang: 'urd', decision: 'approve', reviewer: 'A', sources_used: 'made-up-source' }],
    today: TODAY,
  });
  assert.equal(result.applied, 0);
  assert.match(result.problems[0], /unknown source/);
  assert.equal(JSON.stringify(rows), before);
});

test('CSV round-trips quotes, commas and line breaks', () => {
  const rows = [{ category: 'X', eng: 'Say "hi", then go\nnow', urd: 'ہیلو', pus: 'سلام' }];
  const ledger = { schema: 1, entries: {} };
  sync({ rows, ledger });
  const parsed = parseCsv(exportCsv({ rows, ledger }));
  assert.equal(parsed[0].eng, 'Say "hi", then go\nnow');
});

test('the phrasebook file keeps its exact layout when rewritten by the tool', () => {
  const file = fs.readFileSync(FILES.phrases, 'utf8');
  assert.equal(formatRows(JSON.parse(file)), file);
});

test('the registry rejects non-https urls and malformed dates', () => {
  const { rows, ledger } = fresh();
  const bad = { schema: 1, sources: [{ id: 'x', name: 'x', url: 'http://example.org', languages: ['urd'], role: 'primary', scope: 'x', checked: '23/12/2026', availability: 'active' }] };
  const errors = check({ rows, ledger, sources: bad, today: TODAY }).errors.join('\n');
  assert.match(errors, /https/);
  assert.match(errors, /YYYY-MM-DD/);
});

test('sources older than 90 days produce a re-check warning', () => {
  const { rows, ledger } = fresh();
  const result = check({ rows, ledger, sources, today: '2027-06-01' });
  assert.ok(result.warnings.length >= 1);
});

test('the committed ledger matches the committed phrasebook and registry', () => {
  const rows = JSON.parse(fs.readFileSync(FILES.phrases, 'utf8'));
  const ledger = JSON.parse(fs.readFileSync(FILES.ledger, 'utf8'));
  const registry = JSON.parse(fs.readFileSync(FILES.sources, 'utf8'));
  const result = check({ rows, ledger, sources: registry, today: TODAY });
  assert.deepEqual(result.errors, []);
});
