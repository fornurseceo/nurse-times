"""새 기사 한 건을 사이트에 넣는다.

사용: python .github/scripts/new_article.py 기사.json

기사.json 예시
{
  "board": "hospital",             # hospital university visit jobs library enursing paper tube
  "sub": "",                       # 소분류 (visit·jobs·library·enursing 만, 예: "국내 간호사")
  "reporter": "이도해 기자",
  "title": "제목",
  "subs": ["부제1", "부제2"],
  "photo": "/절대/경로/사진.jpg",    # 대표 사진(본문 맨 위에 들어감), 없으면 빼도 됨
  "caption": "대한간호협회 제공",
  "body": ["문단", "## 중간제목", "문단", ...],   # '## ' 로 시작하면 중간제목
  "time": "2026.12.10 11:40"       # 빼면 지금 시각(한국)
}

하는 일
- news/번호.html 기사 페이지 만들기 (번호 = 지금 가장 큰 번호 + 1, 21702~21706 은 예전 업체 기사 몫으로 건너뜀)
- 사진을 news/photo/YYYYMM/ 에 줄여 넣고 목록용 작은 사진을 news/thumbnail/YYYYMM/ 에 만들기
- 게시판 목록 맨 위에 넣고 건수 고치기
- 같은 게시판 바로 전 기사의 '다음 기사' 링크 잇기
- 첫 화면 시계 둘레 카드(index.html, data/intro-cards.json)를 이 기사로 바꾸기
"""
import datetime, html, json, os, re, sys

from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
os.chdir(ROOT)
BOARDS = {"hospital": "병원뉴스", "university": "대학뉴스", "visit": "널스탐방", "jobs": "널스채용",
          "library": "널싱서재", "enursing": "이널싱", "paper": "간호논문", "tube": "널싱튜브"}
TEMPLATE = "news/21693.html"
esc = lambda t: html.escape(t, quote=False)
attr = lambda t: html.escape(t, quote=True)

spec = json.load(open(sys.argv[1], encoding="utf-8"))
board = spec["board"]; bname = BOARDS[board]
kst = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))
when = spec.get("time") or kst.strftime("%Y.%m.%d %H:%M")
ym = when[:4] + when[5:7]

nums = [int(f[:-5]) for f in os.listdir("news") if re.fullmatch(r"\d+\.html", f)]
aid = int(spec.get("id") or max(nums + [21706]) + 1)
page = f"news/{aid}.html"

# 사진
img_html, thumb = "", None
if spec.get("photo"):
    os.makedirs(f"news/photo/{ym}", exist_ok=True); os.makedirs(f"news/thumbnail/{ym}", exist_ok=True)
    im = Image.open(spec["photo"]).convert("RGB")
    if im.width > 1200:
        im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
    name = f"{aid}_1.jpg"
    im.save(f"news/photo/{ym}/{name}", quality=85, optimize=True, progressive=True)
    w, h = 300, 200
    r = max(w / im.width, h / im.height)
    t = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
    l, tp = (t.width - w) // 2, (t.height - h) // 2
    t.crop((l, tp, l + w, tp + h)).save(f"news/thumbnail/{ym}/{aid}_1_v150.jpg", quality=85, optimize=True)
    photo = f"/news/photo/{ym}/{name}"; thumb = f"/news/thumbnail/{ym}/{aid}_1_v150.jpg"
    cap = spec.get("caption", "")
    img_html = (f'<figure><img loading="lazy" alt="{attr(cap)}" height="{round(im.height * 600 / im.width)}" '
                f'src="{photo}" width="600" />\n<figcaption>{esc(cap)}</figcaption>\n</figure>\n')

body = img_html + "".join(
    f"<h3>{esc(p[3:].strip())}</h3>\n" if p.startswith("## ") else f"<p>{esc(p.strip())}</p>\n"
    for p in spec.get("body", []) if p.strip())
summary = " ".join(p.strip() for p in spec.get("body", []) if p.strip() and not p.startswith("## "))[:190]
if spec.get("body_html"):      # 관리자 화면에서 온 본문 (사진은 이미 news/photo/ 에 저장됨)
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from admin_jobs import first_photo, make_thumb, text_of
    body = spec["body_html"].strip() + "\n"
    summary = text_of(body)[:190]
    photo = spec.get("cover_photo") or first_photo(body)     # cover_photo: 본문에는 안 넣고 목록·공유용으로만 쓰는 사진
    thumb = make_thumb(photo, aid) if photo else None
    spec["body"] = [text_of(body)[:230]]

# 게시판 목록에서 바로 전 기사들
lst = open(f"{board}.html", encoding="utf-8").read()
items = re.findall(r'<li (?:data-off )?data-sub="[^"]*"><a href="news/(\d+)\.html">.*?<h2>(.*?)</h2>', lst, re.S)
prev = items[0] if items else None

# 기사 페이지
tpl = open(TEMPLATE, encoding="utf-8").read()
a, b = tpl.index('<main id="top">'), tpl.index("</main>")
main = tpl[a:b]
sub = (spec.get("sub") or "").strip()
crumbs = f'<li><a href="../index.html">홈</a></li><li><a href="../{board}.html">{bname}</a></li>'
if sub: crumbs += f'<li><a href="../{board}.html?sub={attr(sub)}">{esc(sub)}</a></li>'
main = re.sub(r'(<ol class="crumbs"[^>]*>).*?</ol>', lambda m: m.group(1) + crumbs + "</ol>", main, count=1, flags=re.S)
main = re.sub(r'<h1 class="art-title">.*?</h1>', f'<h1 class="art-title">{esc(spec["title"])}</h1>', main, count=1, flags=re.S)
subs = "".join(f"\n            <li>{esc(s)}</li>" for s in spec.get("subs", []))
main = re.sub(r'<ul class="art-sub">.*?</ul>', f'<ul class="art-sub">{subs}\n          </ul>', main, count=1, flags=re.S)
main = re.sub(r'<p class="byline">.*?</p>', f'<p class="byline"><b>{esc(spec["reporter"])}</b><span>입력 {when}</span></p>', main, count=1, flags=re.S)
main = re.sub(r'(id="artBody">\n).*?(\n        </div>\n\n        <p class="art-copy">)', lambda m: m.group(1) + body.rstrip("\n") + m.group(2), main, count=1, flags=re.S)
main = re.sub(r'data-article="\d+"', f'data-article="{aid}"', main, count=1)
rel = "".join(f'\n            <li><a href="../news/{n}.html">{t}</a></li>' for n, t in items[:4])
main = re.sub(r'(<h2 class="sec-title" id="relTitle">).*?</h2>\s*<ul class="headlines">.*?</ul>',
              rf'\1{bname} 다른 기사</h2>\n          <ul class="headlines">{rel}\n          </ul>', main, count=1, flags=re.S)
nav = (f'\n          <a href="../news/{prev[0]}.html"><small>이전 기사</small>{prev[1]}</a>' if prev else "")
main = re.sub(r'(<nav class="art-nav"[^>]*>).*?(\n\s*<a href="\.\./[a-z]+\.html" class="art-nav-list">)[^<]*</a>',
              lambda m: m.group(1) + nav + re.sub(r'href="[^"]*"', f'href="../{board}.html"', m.group(2)) + f'{bname} 목록</a>', main, count=1, flags=re.S)
doc = tpl[:a] + main + tpl[b:]
# 상단 메뉴: 이 기사 게시판에 불 켜기 (템플릿은 병원뉴스에 켜져 있음)
_g0 = doc.find('<ul class="gnb-list"'); _g1 = doc.find('</ul>\n', doc.find('널싱튜브</a>', _g0)) if _g0 >= 0 else -1
if _g0 >= 0 and _g1 >= 0:
    _g = re.sub(r'(<a href="\.\./[a-z]+\.html") aria-current="page">', r'\1>', doc[_g0:_g1])
    _g = _g.replace(f'<a href="../{board}.html">', f'<a href="../{board}.html" aria-current="page">', 1)
    doc = doc[:_g0] + _g + doc[_g1:]
doc = re.sub(r"<title>.*?</title>", f"<title>{esc(spec['title'])} | 간호사타임즈</title>", doc, count=1, flags=re.S)
for k in ("og:title", "twitter:title"):
    doc = re.sub(rf'(<meta (?:property|name)="{k}" content=")[^"]*', lambda m: m.group(1) + attr(spec["title"]), doc)
for k in ("description", "og:description", "twitter:description"):
    doc = re.sub(rf'(<meta (?:property|name)="{k}" content=")[^"]*', lambda m: m.group(1) + attr(summary[:120]), doc)
doc = re.sub(r'(<meta property="og:url" content=")[^"]*', rf"\1https://www.fornurse.co.kr/news/{aid}.html", doc)
if thumb:
    doc = re.sub(r'(<meta (?:property|name)="(?:og|twitter):image" content=")[^"]*', rf"\1https://www.fornurse.co.kr{photo}", doc)
doc = re.sub(r'<link rel="canonical" href="[^"]*"', f'<link rel="canonical" href="https://www.fornurse.co.kr/news/{aid}.html"', doc)
open(page, "w", encoding="utf-8").write(doc)

# 바로 전 기사에 '다음 기사' 잇기
if prev:
    p = f"news/{prev[0]}.html"; s = open(p, encoding="utf-8").read()
    s = re.sub(r'\n\s*<a href="[^"]*"><small>다음 기사</small>.*?</a>', "", s, count=1, flags=re.S)
    s = re.sub(r'(\n(\s*)<a href="\.\./[a-z]+\.html" class="art-nav-list">)',
               lambda m: f'\n{m.group(2)}<a href="../news/{aid}.html"><small>다음 기사</small>{esc(spec["title"])}</a>' + m.group(1), s, count=1)
    open(p, "w", encoding="utf-8").write(s)

# 게시판 목록
img_li = f'\n            <img src="{thumb}" alt="" width="300" height="200">' if thumb else ""
head = f'<h2>{esc(spec["title"])}</h2>'
if board == "tube" and spec.get("label"):      # 널싱튜브: 사진에 재생 표시, 채널명은 작은 글씨, 제목은 [채널명] 뺀 것
    img_li = f'\n            <span class="thumb-play"><img src="{thumb}" alt="" width="300" height="200"><i aria-hidden="true"></i></span>' if thumb else ""
    head = f'<small class="item-label">{esc(spec["label"])}</small><h2>{esc(spec.get("list_title") or spec["title"])}</h2>'
li = (f'\n          <li data-sub="{attr(sub)}"{"" if thumb else " class=\"no-thumb\""}><a href="news/{aid}.html">{img_li}'
      f'\n            <div>{head}'
      f'\n            <p>{esc(summary)}</p>'
      f'\n            <p class="byline">{esc(spec["reporter"])}<span>{when}</span></p></div></a></li>')
lst = re.sub(r'(<ul class="article-list[^"]*" id="boardList">)', lambda m: m.group(1) + li, lst, count=1)
n = len(re.findall(r'<li data-sub=', lst))
lst = re.sub(r'(<p class="page-count">총 <b>)[0-9,]+', lambda m: m.group(1) + f"{n:,}", lst)
lst = re.sub(r'(<p class="list-note">전체 · )[0-9,]+', lambda m: m.group(1) + f"{n:,}", lst)
open(f"{board}.html", "w", encoding="utf-8").write(lst)

# 첫 화면 시계 둘레 카드
if thumb:
    ix = open("index.html", encoding="utf-8").read()
    t = attr(spec["title"]); d = when[5:10]
    ix = re.sub(rf'(<a class="ring-card" style="[^"]*" href="{board}\.html") data-article="[^"]*" data-theme="([^"]*)" data-date="[^"]*" data-title="[^"]*"><img src="[^"]*" alt="[^"]*">',
                lambda m: f'{m.group(1)} data-article="news/{aid}.html" data-theme="{m.group(2)}" data-date="{d}" data-title="{t}"><img src="{photo}" alt="{m.group(2)} 최신 기사: {t}">', ix, count=1)
    open("index.html", "w", encoding="utf-8").write(ix)
    cj = json.load(open("data/intro-cards.json", encoding="utf-8"))
    for c in cj["cards"]:
        if c["theme"] == bname:
            c.update(id=str(aid), date=d, title=spec["title"], img=photo, article=f"news/{aid}.html")
    cj["updated"] = kst.strftime("%Y-%m-%d %H:%M")
    json.dump(cj, open("data/intro-cards.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    open("data/intro-cards.json", "a").write("\n")

print(json.dumps({"id": aid, "page": page, "photo": photo if thumb else None, "thumb": thumb, "prev": prev and prev[0]}, ensure_ascii=False))

# 첫 화면 병원뉴스 칸(큰 기사 1 + 작은 기사 2 + 목록 5): 새 기사를 큰 기사로, 나머지는 한 칸씩 밀기
if board == "hospital" and thumb:
    ix = open("index.html", encoding="utf-8").read()
    a = ix.index('<div class="news-top">'); b = ix.index("</ul>", ix.index('<ul class="headlines headlines--thumb">', a)) + 5
    blk = ix[a:b]
    cards = re.findall(r'<article class="card[^"]*"><a href="([^"]+)">\s*<figure><img src="([^"]+)".*?<h3>(.*?)</h3>', blk, re.S)
    heads = re.findall(r'<li><a href="([^"]+)"><img src="([^"]+)"[^>]*><span>(.*?)</span></a></li>', blk)
    def thumb_of(href, src):
        m = re.search(r"news/(\d+)\.html", href)
        if m:
            t = re.search(r'<li [^>]*><a href="news/%s\.html">\s*<img src="([^"]+)"' % m.group(1), lst)
            if t: return t.group(1)
        return src
    old_big, c1, c2 = cards[0], cards[1], cards[2]
    sm = lambda c, lazy=' loading="lazy"': (f'\n          <article class="card"><a href="{c[0]}">\n            <figure><img src="{c[1]}" alt="" width="500" height="333"{lazy}></figure>\n            <h3>{c[2]}</h3></a></article>')
    big_sum = " ".join(p.strip() for p in spec["body"] if p.strip() and not p.startswith("## "))[:230]
    new = ('<div class="news-top">'
           f'\n          <article class="card card--big"><a href="news/{aid}.html">\n            <figure><img src="{photo}" alt="" width="500" height="333"></figure>'
           f'\n            <h3>{esc(spec["title"])}</h3>\n            <p class="card-sum">{esc(big_sum)}</p></a></article>'
           + sm(old_big) + sm(c1) + '\n        </div>\n        <ul class="headlines headlines--thumb">'
           + "".join(f'\n          <li><a href="{h}"><img src="{s}" alt="" width="150" height="100" loading="lazy"><span>{t}</span></a></li>'
                     for h, s, t in ([(c2[0], thumb_of(c2[0], c2[1]), c2[2])] + heads)[:5])
           + "\n        </ul>")
    open("index.html", "w", encoding="utf-8").write(ix[:a] + new + ix[b:])

# 첫 화면 널싱튜브 칸(최근 영상 6개): 새 영상을 맨 앞에, 맨 뒤 하나는 뺌
if board == "tube" and thumb and spec.get("label"):
    ix = open("index.html", encoding="utf-8").read()
    m = re.search(r'(<ul class="tube-list[^"]*"[^>]*>)(.*?)(\n\s*</ul>)', ix, re.S)
    if m:
        old = re.findall(r'\n\s*<li>.*?</li>', m.group(2), re.S)
        new = (f'\n          <li><a href="news/{aid}.html"><figure><img src="{photo}" alt="" width="350" height="197" loading="lazy">'
               f'<span class="play" aria-hidden="true"></span></figure><p class="tube-ch">{esc(spec["label"])}</p>'
               f'<h3>{esc(spec.get("list_title") or spec["title"])}</h3></a></li>')
        ix = ix[:m.start()] + m.group(1) + new + "".join(old[:5]) + m.group(3) + ix[m.end():]
        open("index.html", "w", encoding="utf-8").write(ix)

# 많이 본 기사 다시 채우기 (관리자 화면에서 부를 때는 마지막에 한 번만)
if not os.environ.get("NT_SKIP_BEST"):
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import best_list
    best_list.update()
