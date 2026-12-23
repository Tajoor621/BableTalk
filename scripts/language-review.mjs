#!/usr/bin/env node
// Language review ledger for the phrasebook. Reviewer status follows the exact text: any edit
// to a translation marks it for review again, and its reviewer history is kept.
// Commands: sync [--prune] | check [--release] [--as-of YYYY-MM-DD] | export [file] | import <file>
// See docs/LANGUAGE_REVIEW.md.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FILES = {
  phrases: path.join(ROOT, 'src/translate/phrases.json'),
  ledger: path.join(ROOT, 'src/translate/review-ledger.json'),
  sources: path.join(ROOT, 'src/translate/language-sources.json'),
};
export const LANGS = ['urd', 'pus', 'cmn'];
export const STATUSES = ['draft', 'needs-review', 'reviewed', 'disputed'];
export const AVAILABILITY = ['active', 'restricted', 'print', 'unverified'];
export const SOURCE_MAX_AGE_DAYS = 90;
export const SUGGESTED = {
  urd: ['ptv-news-urdu', 'rekhta-dictionary', 'oxford-english-urdu'],
  pus: ['bbc-pashto', 'ptv-national-pashto'],
  cmn: ['cn-care-labels'],
};
const MEANING_SOURCE = 'bbc-news-english';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const hashText = text => crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
const keyOf = (eng, lang) => `${eng}\u0000${lang}`;
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Preserve the current compact one-row-per-line phrasebook, including aliases. */
export function formatRows(rows) {
  return '[\n' + rows.map(row => '  ' + JSON.stringify(row)).join(',\n') + '\n]\n';
}

/** Creates draft records, flags changed texts, and optionally prunes records for removed phrases. */
export function sync({ rows, ledger, prune = false }) {
  const entries = ledger.entries;
  const expected = new Set();
  let created = 0;
  let changed = 0;
  for (const row of rows) {
    for (const lang of LANGS) {
      const text = row[lang];
      if (!text) continue;
      expected.add(keyOf(row.eng, lang));
      const hash = hashText(text);
      entries[row.eng] ??= {};
      const rec = entries[row.eng][lang];
      if (!rec) {
        entries[row.eng][lang] = { status: 'draft', hash, reviewer: null, reviewed: null, sources: [], notes: '' };
        created++;
      } else if (rec.hash !== hash) {
        const wasReviewed = rec.status === 'reviewed' || rec.status === 'disputed';
        entries[row.eng][lang] = {
          ...rec,
          status: wasReviewed ? 'needs-review' : 'draft',
          hash,
          previousReviewer: rec.reviewer ?? rec.previousReviewer ?? null,
          previousReviewed: rec.reviewed ?? rec.previousReviewed ?? null,
          reviewer: null,
          reviewed: null,
          sources: [],
        };
        changed++;
      }
    }
  }
  const orphans = [];
  for (const [eng, bucket] of Object.entries(entries)) {
    for (const lang of Object.keys(bucket)) {
      if (!expected.has(keyOf(eng, lang))) {
        orphans.push(`${eng} [${lang}]`);
        if (prune) delete bucket[lang];
      }
    }
    if (prune && !Object.keys(bucket).length) delete entries[eng];
  }
  return { ledger, created, changed, orphans };
}

/** Structural and release checks. Drafts are allowed unless release is true. */
export function check({ rows, ledger, sources, today = todayIso(), release = false }) {
  const errors = [];
  const warnings = [];
  const ids = new Map();
  for (const source of sources.sources ?? []) {
    const label = `source ${source.id ?? '(no id)'}`;
    if (ids.has(source.id)) errors.push(`${label}: duplicate id`);
    ids.set(source.id, source);
    for (const field of ['id', 'name', 'languages', 'role', 'scope', 'checked', 'availability']) {
      const value = source[field];
      if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) {
        errors.push(`${label}: missing ${field}`);
      }
    }
    if (source.url !== null && source.url !== undefined && !/^https:\/\/\S+$/.test(source.url)) {
      errors.push(`${label}: url must be an https address or null`);
    }
    if (source.checked !== undefined && !ISO.test(source.checked)) errors.push(`${label}: checked must be YYYY-MM-DD`);
    if (source.availability !== undefined && !AVAILABILITY.includes(source.availability)) {
      errors.push(`${label}: availability must be one of ${AVAILABILITY.join(', ')}`);
    }
    if (ISO.test(source.checked ?? '') && daysBetween(source.checked, today) > SOURCE_MAX_AGE_DAYS) {
      warnings.push(`${label}: last checked ${source.checked}; re-check it (older than ${SOURCE_MAX_AGE_DAYS} days)`);
    }
  }
  const counts = { total: 0, reviewed: 0, draft: 0, 'needs-review': 0, disputed: 0 };
  const expected = new Set();
  for (const row of rows) {
    for (const lang of LANGS) {
      const text = row[lang];
      if (!text) continue;
      const label = `${row.eng} [${lang}]`;
      expected.add(keyOf(row.eng, lang));
      counts.total++;
      const rec = ledger.entries?.[row.eng]?.[lang];
      if (!rec) {
        errors.push(`${label}: no ledger entry. Run: npm run language:sync`);
        continue;
      }
      if (rec.hash !== hashText(text)) {
        errors.push(`${label}: text changed since the last sync. Run: npm run language:sync`);
        continue;
      }
      if (!STATUSES.includes(rec.status)) {
        errors.push(`${label}: unknown status ${rec.status}`);
        continue;
      }
      counts[rec.status]++;
      if (rec.status === 'reviewed') {
        if (typeof rec.reviewer !== 'string' || !rec.reviewer.trim()) errors.push(`${label}: reviewed without a reviewer name`);
        if (!ISO.test(rec.reviewed ?? '')) errors.push(`${label}: reviewed without a YYYY-MM-DD date`);
        if (!Array.isArray(rec.sources) || !rec.sources.length) errors.push(`${label}: reviewed without a source`);
        for (const id of rec.sources ?? []) {
          if (!ids.has(id)) errors.push(`${label}: unknown source ${id}`);
        }
      }
    }
  }
  for (const [eng, bucket] of Object.entries(ledger.entries ?? {})) {
    for (const lang of Object.keys(bucket)) {
      if (!expected.has(keyOf(eng, lang))) {
        errors.push(`${eng} [${lang}]: orphan ledger entry. Run: npm run language:sync -- --prune`);
      }
    }
  }
  const pending = counts.total - counts.reviewed;
  if (release && pending > 0) errors.push(`release: ${pending} of ${counts.total} translations are not reviewed yet`);
  return { errors, warnings, counts };
}

export function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/** Pending translations for native-speaker review, with the sources to consult. */
export function exportCsv({ rows, ledger }) {
  const header = ['eng', 'lang', 'text', 'status', 'suggested_sources', 'sources_used', 'reviewer', 'decision', 'corrected_text', 'notes'];
  const lines = [header.join(',')];
  for (const row of rows) {
    for (const lang of LANGS) {
      const text = row[lang];
      if (!text) continue;
      const rec = ledger.entries?.[row.eng]?.[lang];
      if (!rec || rec.status === 'reviewed') continue;
      const suggested = [...(SUGGESTED[lang] ?? []), MEANING_SOURCE].join(';');
      lines.push([row.eng, lang, text, rec.status, suggested, '', '', '', '', ''].map(csvCell).join(','));
    }
  }
  return lines.join('\n') + '\n';
}

/** Minimal RFC 4180 parser. Returns one object per data row, keyed by the header. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return body
    .filter(cells => cells.some(cell => cell.trim()))
    .map(cells => Object.fromEntries(header.map((name, index) => [name, cells[index] ?? ''])));
}

/** Applies reviewer decisions in memory. Returns problems and leaves the data unchanged if any are found. */
export function applyReview({ rows, ledger, sources, decisions, today = todayIso() }) {
  const known = new Set((sources.sources ?? []).map(source => source.id));
  const byEng = new Map(rows.map(row => [row.eng, row]));
  const problems = [];
  const plan = [];
  for (const d of decisions) {
    const decision = (d.decision ?? '').trim();
    if (!decision) continue;
    const label = `${d.eng} [${d.lang}]`;
    if (!['approve', 'correct', 'reject'].includes(decision)) {
      problems.push(`${label}: decision must be approve, correct or reject`);
      continue;
    }
    if (!(d.reviewer ?? '').trim()) {
      problems.push(`${label}: reviewer name is required`);
      continue;
    }
    const row = byEng.get(d.eng);
    if (!row || !LANGS.includes(d.lang) || !row[d.lang]) {
      problems.push(`${label}: no matching phrase`);
      continue;
    }
    const used = (d.sources_used ?? '').split(';').map(s => s.trim()).filter(Boolean);
    if (decision !== 'reject' && !used.length) {
      problems.push(`${label}: name at least one source in sources_used`);
      continue;
    }
    const unknown = used.filter(id => !known.has(id));
    if (unknown.length) {
      problems.push(`${label}: unknown source ${unknown.join(', ')}`);
      continue;
    }
    if (decision === 'correct' && !(d.corrected_text ?? '').trim()) {
      problems.push(`${label}: corrected_text is required for correct`);
      continue;
    }
    plan.push({ ...d, decision, used });
  }
  if (problems.length) return { problems, applied: 0 };
  for (const p of plan) {
    if (p.decision === 'correct') byEng.get(p.eng)[p.lang] = p.corrected_text.trim();
  }
  sync({ rows, ledger });
  for (const p of plan) {
    const rec = ledger.entries[p.eng][p.lang];
    Object.assign(rec, {
      status: p.decision === 'reject' ? 'disputed' : 'reviewed',
      reviewer: p.reviewer.trim(),
      reviewed: today,
      sources: p.decision === 'reject' ? [] : p.used,
      notes: p.notes ?? '',
    });
  }
  return { problems: [], applied: plan.length };
}

function load(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function save(file, value) {
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function main(argv) {
  const [command, ...rest] = argv;
  const flag = name => rest.includes(name);
  const option = name => {
    const index = rest.indexOf(name);
    return index >= 0 ? rest[index + 1] : undefined;
  };
  const positional = rest.find((arg, index) => !arg.startsWith('--') && rest[index - 1] !== '--as-of');
  const rows = load(FILES.phrases);
  const sources = load(FILES.sources);
  const ledger = fs.existsSync(FILES.ledger) ? load(FILES.ledger) : { schema: 1, entries: {} };
  const today = option('--as-of') ?? todayIso();
  switch (command) {
    case 'sync': {
      const result = sync({ rows, ledger, prune: flag('--prune') });
      save(FILES.ledger, result.ledger);
      console.log(`created ${result.created}, marked for review ${result.changed}, orphans ${result.orphans.length}${flag('--prune') ? ' (pruned)' : ''}`);
      for (const orphan of result.orphans) console.log(`  orphan: ${orphan}`);
      return 0;
    }
    case 'check': {
      const result = check({ rows, ledger, sources, today, release: flag('--release') });
      for (const warning of result.warnings) console.log(`warning: ${warning}`);
      for (const error of result.errors) console.error(`error: ${error}`);
      const c = result.counts;
      console.log(`translations ${c.total}: reviewed ${c.reviewed}, draft ${c.draft}, needs review ${c['needs-review']}, disputed ${c.disputed}`);
      console.log(result.errors.length ? `check failed with ${result.errors.length} error(s)` : 'check passed');
      return result.errors.length ? 1 : 0;
    }
    case 'export': {
      const file = positional ?? 'language-review-pending.csv';
      save(file, exportCsv({ rows, ledger }));
      console.log(`wrote ${file}`);
      return 0;
    }
    case 'import': {
      if (!positional) {
        console.error('usage: language-review.mjs import <file.csv>');
        return 2;
      }
      const result = applyReview({ rows, ledger, sources, decisions: parseCsv(fs.readFileSync(positional, 'utf8')), today });
      if (result.problems.length) {
        for (const problem of result.problems) console.error(`error: ${problem}`);
        console.error('nothing was changed');
        return 1;
      }
      save(FILES.ledger, ledger);
      save(FILES.phrases, formatRows(rows));
      console.log(`applied ${result.applied} decision(s); run check to confirm`);
      return 0;
    }
    default:
      console.error('usage: language-review.mjs sync [--prune] | check [--release] [--as-of DATE] | export [file] | import <file>');
      return 2;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
