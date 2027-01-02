"""Add CC BY-SA 4.0 bilingual TEI data to the generated library."""
import hashlib
import gzip
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

dest=Path(__file__).resolve().parents[1]/'web/dictionaries/library'
catalog=dest/'catalog.json'
meta=json.loads(catalog.read_text())
pairs='es:spa de:deu fr:fra it:ita ru:rus tr:tur bg:bul ca:cat cs:ces da:dan et:est fi:fin id:ind ja:jpn no:nor sv:swe ga:gle lt:lit nl:nld pt:por el:ell pl:pol'
ns='{http://www.tei-c.org/ns/1.0}'
for pair in pairs.split():
    tag,code=pair.split(':')
    src=Path(sys.argv[1])/('eng-'+code+'.tei')
    header=src.open().read(4000)
    assert 'licenses/by-sa/4.0/' in header and '2026.12.07' in header
    rows=[]
    for _,entry in ET.iterparse(src):
        if entry.tag!=ns+'entry':
            continue
        head=entry.findtext(ns+'form/'+ns+'orth')
        pos=entry.findtext(ns+'gramGrp/'+ns+'pos','word')
        if not head or pos=='pn':
            entry.clear()
            continue
        # Retain separate senses. Avoid combining translations for unrelated meanings.
        for sense in entry.findall(ns+'sense'):
            targets=[q.text.strip() for q in sense.findall(ns+'cit[@type="trans"]/'+ns+'quote') if q.text and q.text.strip()]
            glosses=[d.text for d in sense.findall(ns+'sense/'+ns+'def') if d.text]
            if targets:
                rows.append([head,pos,targets,'; '.join(glosses[:3])])
        entry.clear()
    data=gzip.compress(json.dumps(rows,ensure_ascii=False,separators=(',',':')).encode(),compresslevel=6,mtime=0)
    (dest/(tag+'.bin')).write_bytes(data)
    meta[tag]=dict(entries=len(rows),size=len(data),sha256=hashlib.sha256(data).hexdigest(),
        source='https://download.wikdict.com/dictionaries/tei/no-infl/'+src.name,
        sourceSha256=hashlib.file_digest(src.open('rb'),'sha256').hexdigest(),wikdict=True)
    print(tag,len(rows),len(data),flush=True)
catalog.write_text(json.dumps(meta,indent=2)+'\n')
