#!/usr/bin/env python3
"""Build compact, attributed offline lookup packs from downloaded Kaikki JSONL.
Run with the Pashto and Urdu language-specific files, not the full dump.
No source files or private inputs are committed.
"""
import hashlib
import json
import pathlib
import re
import sys
import unicodedata

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / 'web' / 'dictionaries'
POS = {'noun', 'verb', 'adj', 'adv', 'pron', 'num', 'intj', 'phrase',
       'prep', 'postp', 'conj', 'det', 'particle'}
EXCLUDED = {'obsolete', 'archaic', 'misspelling', 'form-of', 'alt-of', 'offensive',
            'vulgar', 'derogatory', 'abbreviation', 'historical'}
ARABIC = re.compile(r'[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff]')
ENGLISH = re.compile(r'[A-Za-z]')


def compact(path, lang):
    terms = {}
    with path.open(encoding='utf-8') as stream:
        for line in stream:
            data = json.loads(line)
            word = unicodedata.normalize('NFC', data.get('word', '')).strip()
            pos = data.get('pos')
            if data.get('lang_code') != lang or pos not in POS or not ARABIC.search(word) or len(word) > 80:
                continue
            for sense in data.get('senses', []):
                if EXCLUDED.intersection(sense.get('tags', [])) or sense.get('form_of') or sense.get('alt_of'):
                    continue
                for gloss in sense.get('glosses', []):
                    gloss = ' '.join(gloss.split())
                    if not 1 <= len(gloss) <= 100 or not ENGLISH.search(gloss) or ARABIC.search(gloss):
                        continue
                    if gloss.lower().startswith(('alternative ', 'inflection of ', 'plural of ', 'form of ', 'see ', 'misspelling')):
                        continue
                    terms.setdefault((word, pos), set()).add(gloss)
    return [[w, p, sorted(values, key=lambda v: (len(v), v))[:6]]
            for (w, p), values in sorted(terms.items())]


def main():
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python3 scripts/build-web-dictionaries.py PASHTO.jsonl URDU.jsonl')
    OUT.mkdir(exist_ok=True)
    for path in OUT.glob('??-*.json'):
        path.unlink()
    manifest = {}
    for lang, name, arg in [('ps', 'Pashto', sys.argv[1]), ('ur', 'Urdu', sys.argv[2])]:
        source = pathlib.Path(arg)
        rows = compact(source, lang)
        # Small shards simplify bounded deployment, loading and code review.
        files, batch, count = [], [], 2
        def save():
            filename = f'{lang}-{len(files)+1:02}.json'
            (OUT / filename).write_text(json.dumps(batch, ensure_ascii=False, separators=(',', ':'))+'\n', encoding='utf-8')
            files.append(filename)
        for row in rows:
            size = len(json.dumps(row, ensure_ascii=False, separators=(',', ':')).encode('utf-8')) + 1
            if batch and count + size > 35000:
                save()
                batch, count = [], 2
            batch.append(row)
            count += size
        if batch:
            save()
        manifest[lang] = {
            'source': f'https://kaikki.org/dictionary/{name}/kaikki.org-dictionary-{name}.jsonl',
            'sourceSha256': hashlib.sha256(source.read_bytes()).hexdigest(),
            'license': 'CC-BY-SA-4.0',
            'entries': len(rows),
            'files': files,
        }
        print(lang, len(rows), len(files), 'shards')
    (OUT/'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


if __name__ == '__main__':
    main()
