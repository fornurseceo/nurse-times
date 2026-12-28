#!/usr/bin/env python3
"""검색용 본문 색인 만들기: news/*.html 의 기자명·본문을 data/search/ 에 나눠 저장.
기사 번호 500개 단위로 파일을 나눠, 새 기사가 들어와도 마지막 파일만 바뀜.
미공개 기사(data/hidden.json)는 넣지 않음."""
import glob, html, json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'data', 'search')
STEP = 500

def text_of(s):
    s = re.sub(r'<(script|style)[^>]*>.*?</\1>', ' ', s, flags=re.S | re.I)
    s = html.unescape(re.sub(r'<[^>]+>', ' ', s))
    return re.sub(r'\s+', ' ', s).strip()

def main():
    try:
        hidden = set(str(x) for x in json.load(open(os.path.join(ROOT, 'data', 'hidden.json'), encoding='utf-8')).get('ids', []))
    except Exception:
        hidden = set()
    shards = {}
    for f in glob.glob(os.path.join(ROOT, 'news', '*.html')):
        n = os.path.basename(f)[:-5]
        if not n.isdigit() or n in hidden:
            continue
        s = open(f, encoding='utf-8').read()
        by = re.search(r'<p class="byline"><b>(.*?)</b>', s)
        body = re.search(r'id="artBody">(.*?)<p class="art-copy"', s, re.S)
        if not body:
            body = re.search(r'id="artBody">(.*?)</article>', s, re.S)
        t = ((text_of(by.group(1)) + ' ') if by else '') + (text_of(body.group(1)) if body else '')
        if t.strip():
            shards.setdefault(int(n) // STEP, {})[n] = t
    os.makedirs(OUT, exist_ok=True)
    names = []
    for k in sorted(shards):
        name = '%d.json' % k
        names.append(name)
        d = dict(sorted(shards[k].items(), key=lambda x: int(x[0])))
        data = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
        p = os.path.join(OUT, name)
        if not os.path.exists(p) or open(p, encoding='utf-8').read() != data:
            open(p, 'w', encoding='utf-8').write(data)
    for old in os.listdir(OUT):
        if old.endswith('.json') and old != 'index.json' and old not in names:
            os.remove(os.path.join(OUT, old))
    idx = json.dumps({'files': names}, ensure_ascii=False)
    p = os.path.join(OUT, 'index.json')
    if not os.path.exists(p) or open(p, encoding='utf-8').read() != idx:
        open(p, 'w', encoding='utf-8').write(idx)
    print('색인 파일', len(names), '개')

if __name__ == '__main__':
    main()
