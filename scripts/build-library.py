"""Build the browser's optional dictionary data from local open data snapshots.
Usage and download sources in web/dictionaries/library/README.md.
"""
from pathlib import Path
import gzip, json, re, sys, unicodedata, hashlib
from urllib.parse import quote
from collections import defaultdict

src = Path(sys.argv[1])
root = Path(__file__).resolve().parents[1] / 'web'
out = root / 'dictionaries/library'
out.mkdir(exist_ok=True)
meta = {}


def save(name, obj, **kwargs):
    raw = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode()
    data = gzip.compress(raw, compresslevel=7, mtime=0)
    (out / (name + '.bin')).write_bytes(data)
    meta[name] = dict(size=len(data), sha256=hashlib.sha256(data).hexdigest(), **kwargs)
    print(name, len(data), flush=True)


def pictures():
    tags = (root / 'languages.mjs').read_text().splitlines()[1].split("'")[1].split()+['eo', 'mt', 'te']
    all_words = {}
    for tag in tags:
        locale = {'tl':'fil','ns':'nso'}.get(tag,tag)
        words = {}
        annot = src / 'cldr/package/annotations' / locale / 'annotations.json'
        if annot.exists():
            data = json.loads(annot.read_text())['annotations']['annotations']
            for icon, row in data.items():
                if ord(icon[0])>=0x2300 and row.get('tts'):
                    words[icon] = row['tts'][0]
        for kind in ['territories','languages']:
            path = src / 'names/package/main' / locale / (kind+'.json')
            if not path.exists():
                continue
            names = json.loads(path.read_text())['main'][locale]['localeDisplayNames'][kind]
            for key, value in names.items():
                if key.isalpha() and len(key)==2 and key not in ('ZZ','XX'):
                    words[key] = value
        if words:
            all_words[tag] = words
    save('visual', all_words, counts={k:len(v) for k,v in all_words.items()})
    (out/'UNICODE.txt').write_bytes((src/'cldr/package/LICENSE').read_bytes())


def wiktionary(tag):
    raw = src/(tag+'.jsonl')
    terms = defaultdict(set)
    excluded = set('archaic obsolete derogatory offensive vulgar form-of alt-of historical misspelling'.split())
    with raw.open() as file:
        for line in file:
            item = json.loads(line)
            pos = item.get('pos')
            if item.get('lang_code')!=tag or pos not in 'noun verb adj adv pron num intj phrase prep postp conj det particle'.split():
                continue
            name = item['lang']
            word = unicodedata.normalize('NFC',item['word'].strip())
            if not word or len(word)>70 or (tag in ['fa','ar'] and not re.search('[\u0600-\u06ff]',word)):
                continue
            if tag == 'ar':
                # Only trust a vocalized head with the same consonantal spelling.
                for template in item.get('head_templates', []):
                    head = unicodedata.normalize('NFC', template.get('args', {}).get('1', ''))
                    if head != word and re.sub('[\u064b-\u0652\u0670]', '', head) == word:
                        word = head
                        break
            for sense in item['senses']:
                if sense.get('form_of') or sense.get('alt_of') or excluded.intersection(sense.get('tags',[])):
                    continue
                for gloss in sense.get('glosses',[]):
                    gloss=' '.join(gloss.split())
                    if len(gloss)<=125 and re.search('[a-zA-Z]',gloss) and not gloss.lower().startswith(('alternative ', 'inflection of ', 'plural of ', 'form of ', 'see ', 'misspelling')):
                        terms[word,pos].add(gloss)
    rows=[[w,p,sorted(values) if tag == 'ar' else sorted(values,key=lambda v:(len(v),v))[:6]] for (w,p),values in sorted(terms.items())]
    url='https://kaikki.org/dictionary/'+quote(name)+'/kaikki.org-dictionary-'+name.replace(' ','')+'.jsonl'
    save(tag,rows,entries=len(rows),source=url,sourceSha256=hashlib.file_digest(raw.open('rb'),'sha256').hexdigest())


def english():
    rows, keys, edges = [], {}, []
    for pos in ['noun','verb','adj','adv']:
        path=src/'wn/package/dict'/('data.'+pos)
        if pos=='noun':
            (out/'WORDNET.txt').write_text(''.join(line[4:].rstrip()+'\n' for line in path.read_text().splitlines()[:29]))
        for line in path.open():
            if not line[0].isdigit():
                continue
            left, gloss=line.strip().split(' | ',1)
            cols=left.split()
            end=4+2*int(cols[3],16)
            words=[re.sub(r'\((?:a|p|ip)\)$','',w.replace('_',' ')) for w in cols[4:end:2]]
            keys[cols[2].replace('s','a'),cols[0]]=len(rows)
            for i in range(end+1,end+1+4*int(cols[end]),4):
                rel,other,kind,indices=cols[i:i+4]
                if rel in ('!','+') and indices!='0000':
                    edges.append((len(rows),rel,kind,other,int(indices[:2],16)-1,int(indices[2:],16)-1))
            rows.append([words,pos,gloss,[]])
    for idx,rel,kind,other,a,b in edges:
        dest=rows[keys[kind,other]][0]
        if 0<=b<len(dest) and 0<=a<len(rows[idx][0]):
            rows[idx][3].append([a,rel,dest[b]])
    save('english',rows,entries=len(rows))


def chinese():
    rows=[]
    raw=src/'cedict.gz'
    with gzip.open(raw,'rt',encoding='utf-8') as file:
        for line in file:
            if line.startswith('#') or not line.strip():
                continue
            traditional,simple,rest=line.strip().split(' ',2)
            pinyin,meanings=rest.split('] /',1)
            rows.append([simple,'entry',meanings.rstrip('/').split('/'),traditional,pinyin[1:]])
    save('zh',rows,entries=len(rows),source='https://www.mdbg.net/chinese/dictionary?page=cc-cedict',sourceSha256=hashlib.file_digest(raw.open('rb'),'sha256').hexdigest())


def reverse_tables():
    """Index English Wiktionary translation groups by target language."""
    raw=src/'English.jsonl.gz'
    groups=defaultdict(set)
    codes=['ig','lg','nso','si','sl','sh','tn']
    keys=tuple(('"code": "'+tag+'"').encode() for tag in codes)
    with gzip.open(raw) as stream:
        for line in stream:
            if not any(key in line for key in keys):
                continue
            item=json.loads(line)
            if item.get('lang_code')!='en' or item.get('pos') not in ('noun','verb','adj','adv','prep','pron','num','phrase','intj'):
                continue
            for tr in item.get('translations',[])+[entry for sense in item.get('senses',[]) for entry in sense.get('translations',[])]:
                lang=tr.get('code')
                word=tr.get('word','').strip()
                if lang not in codes or not word or len(word)>80 or set(tr.get('tags',[])).intersection(['archaic','obsolete','vulgar','offensive','derogatory']):
                    continue
                tag='ns' if lang=='nso' else lang
                groups[tag,item['word'],item['pos'],tr.get('sense','')[:160]].add(word)
    digest=hashlib.file_digest(raw.open('rb'),'sha256').hexdigest()
    for tag in 'ig lg ns si sl sh tn'.split():
        rows=[[word,pos,sorted(words),sense] for (code,word,pos,sense),words in sorted(groups.items()) if code==tag]
        assert rows, tag
        save(tag,rows,entries=len(rows),optional=True,reverse=True,
             source='https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz',sourceSha256=digest)


if '--extend' in sys.argv:
    catalog=out/'catalog.json'
    meta=json.loads(catalog.read_text())
    for code in 'af am ast az ba be bn br cy gd gl gu ha he hu hy is jv ka kk km kn ko lb lo lv mk ml mn mr ms my ne or pa ro sd sk so sq sw ta th uk uz vi wo xh yo zu mt te'.split():
        wiktionary(code)
        assert meta[code]['entries'], code
        meta[code]['optional']=True
    reverse_tables()
    catalog.write_text(json.dumps(meta,indent=2)+'\n')
    sys.exit()


pictures()
english()
chinese()
for code in 'fa ar ht fy ilo ln mg yi ss eo tl oc su ceb ff hi'.split():
    wiktionary(code)
(out/'catalog.json').write_text(json.dumps(meta,indent=2)+'\n')
