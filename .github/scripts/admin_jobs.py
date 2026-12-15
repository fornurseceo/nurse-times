"""관리자 화면(/admin/)에서 보낸 일을 사이트에 반영한다.

관리자 화면 → 댓글 서버(Cloudflare) → 이 저장소 admin-queue/*.json 으로 접수
→ GitHub Actions(.github/workflows/admin-jobs.yml)가 이 파일을 돌려 처리하고 접수 파일은 지움.

접수 파일 하나 = 일 하나
  {"action": "create", "board", "reporter", "title", "subs": [], "html": 본문, "images": {"1": "base64 jpg"}}
  {"action": "edit",   "id", "reporter", "title", "subs", "html", "images"}
  {"action": "hide" | "show" | "delete", "id"}
본문 html 의 새 사진은 src="__IMG_1__" 처럼 들어오고, 여기서 news/photo/ 에 저장한 주소로 바꾼다.
"""
import base64, datetime, glob, html, io, json, os, re, subprocess, sys
from html.parser import HTMLParser

from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
os.chdir(ROOT)
BOARDS = {"hospital": "병원뉴스", "university": "대학뉴스", "visit": "널스탐방", "jobs": "널스채용",
          "library": "널싱서재", "enursing": "이널싱", "paper": "간호논문", "tube": "널싱튜브"}
KST = datetime.timezone(datetime.timedelta(hours=9))
esc = lambda t: html.escape(t, quote=False)
attr = lambda t: html.escape(t, quote=True)
rd = lambda p: open(p, encoding="utf-8").read()


def wr(p, s):
    with open(p, "w", encoding="utf-8") as f:
        f.write(s)


def now():
    return datetime.datetime.now(KST).strftime("%Y.%m.%d %H:%M")


# ---------------- 본문 정리 (허용한 태그·속성만 남김) ----------------
ALLOW = {
    "p": (), "br": (), "strong": (), "b": (), "em": (), "i": (), "u": (), "s": (), "sup": (), "sub": (),
    "h2": (), "h3": (), "h4": (), "blockquote": (), "hr": (), "ul": (), "ol": (), "li": (),
    "figure": ("class",), "figcaption": (), "img": ("src", "alt", "width", "height"),
    "a": ("href", "target"), "table": (), "thead": (), "tbody": (), "tr": (),
    "td": ("colspan", "rowspan"), "th": ("colspan", "rowspan"), "div": (), "span": (),
    "iframe": ("src", "width", "height", "title"),
}
VOID = {"br", "hr", "img"}
DROP = {"script", "style", "noscript", "object", "embed", "form", "input", "button", "select", "textarea", "svg", "math", "template"}


class Clean(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.out, self.skip, self.stack = [], 0, []

    def handle_starttag(self, tag, attrs):
        if tag in DROP:
            if tag not in VOID: self.skip += 1
            return
        if self.skip or tag not in ALLOW: return
        keep = []
        for k, v in attrs:
            if k not in ALLOW[tag] or v is None: continue
            if k in ("src", "href"):
                v = v.strip()
                if tag == "iframe" and not re.match(r"https://(www\.)?(youtube\.com|youtube-nocookie\.com)/embed/", v): return
                if tag != "iframe" and not re.match(r"(https?:|/|\.\./|#|mailto:|__IMG_\d+__$)", v, re.I): continue
            if k in ("width", "height", "colspan", "rowspan") and not re.fullmatch(r"\d{1,4}", v): continue
            if k == "target": v = "_blank"
            if k == "class":      # 사진 자리(왼쪽·오른쪽)와 크기(작게·보통)만 허용
                v = " ".join(c for c in v.split() if c in ("fig-left", "fig-right", "fig-s", "fig-m"))
                if not v: continue
            keep.append(f' {k}="{attr(v)}"')
        if tag == "a" and any(k.startswith(" target") for k in keep): keep.append(' rel="noopener"')
        if tag == "img":
            if not any(k.startswith(" src=") for k in keep): return
            keep.insert(0, ' loading="lazy"')
        if tag == "iframe":
            keep += [' allowfullscreen=""', ' frameborder="0"', ' loading="lazy"',
                     ' allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"']
        self.out.append(f"<{tag}{''.join(keep)}>" if tag not in ("img",) else f"<{tag}{''.join(keep)} />")
        if tag not in VOID: self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID and self.stack and self.stack[-1] == tag:
            self.stack.pop(); self.out.append(f"</{tag}>")

    def handle_endtag(self, tag):
        if tag in DROP:
            self.skip = max(0, self.skip - 1); return
        if self.skip or tag not in ALLOW or tag in VOID or tag not in self.stack: return
        while self.stack:
            t = self.stack.pop(); self.out.append(f"</{t}>")
            if t == tag: break

    def handle_data(self, d):
        if not self.skip: self.out.append(esc(d))

    def handle_entityref(self, n):
        if not self.skip: self.out.append(f"&{n};")

    def handle_charref(self, n):
        if not self.skip: self.out.append(f"&#{n};")

    def result(self):
        while self.stack: self.out.append(f"</{self.stack.pop()}>")
        s = "".join(self.out)
        s = re.sub(r"<(p|div|span|strong|b)>(\s|&nbsp;|<br />|<br>)*</\1>", "", s)     # 빈 문단
        s = re.sub(r"\s*(<(?:p|h2|h3|h4|figure|table|ul|ol|blockquote|hr|div|iframe)[ >/])", r"\n\1", s)
        return s.strip()


def clean(h):
    c = Clean(); c.feed(h); c.close(); return c.result()


def text_of(h):
    h = re.sub(r"<figcaption>.*?</figcaption>", " ", h, flags=re.S)
    t = html.unescape(re.sub(r"<[^>]+>", " ", h))
    return re.sub(r"\s+", " ", t).strip()


# ---------------- 사진 ----------------
def save_images(h, images, aid):
    """__IMG_n__ 자리의 새 사진을 저장하고 주소를 바꿔 넣음"""
    ym = datetime.datetime.now(KST).strftime("%Y%m")
    os.makedirs(f"news/photo/{ym}", exist_ok=True)

    def one(m):
        data = images.get(m.group(1))
        if not data: return 'src=""'
        im = Image.open(io.BytesIO(base64.b64decode(data.split(",")[-1])))
        im = im.convert("RGB")
        if im.width > 1200:
            im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
        k = 1
        while os.path.exists(f"news/photo/{ym}/{aid}_{k}.jpg"): k += 1
        p = f"news/photo/{ym}/{aid}_{k}.jpg"
        im.save(p, quality=85, optimize=True, progressive=True)
        return f'src="/{p}" width="600" height="{round(im.height * 600 / im.width)}"'

    h = re.sub(r'src="__IMG_(\d+)__"(?: width="\d+")?(?: height="\d+")?', one, h)
    return re.sub(r'<img loading="lazy" src=""[^>]*>', "", h)


def first_photo(h):
    m = re.search(r'<img[^>]* src="(/news/photo/[^"]+)"', h)
    return m.group(1) if m else None


def make_thumb(photo, aid):
    """목록용 300x200 사진"""
    src = "." + photo
    if not os.path.exists(src): return None
    ym = photo.split("/")[3]
    os.makedirs(f"news/thumbnail/{ym}", exist_ok=True)
    stem = os.path.splitext(os.path.basename(photo))[0]
    if not stem.startswith(f"{aid}_"): stem = f"{aid}_{stem}"      # 다른 기사 사진을 쓴 경우 그 기사 목록 사진을 덮지 않게
    out = f"news/thumbnail/{ym}/{stem}_v150.jpg"
    im = Image.open(src).convert("RGB")
    w, hh = 300, 200
    r = max(w / im.width, hh / im.height)
    t = im.resize((max(w, round(im.width * r)), max(hh, round(im.height * r))), Image.LANCZOS)
    l, tp = (t.width - w) // 2, (t.height - hh) // 2
    t.crop((l, tp, l + w, tp + hh)).save(out, quality=85, optimize=True)
    return "/" + out


# ---------------- 기사 페이지 조각 ----------------
def body_span(s):
    """artBody div 안쪽의 (시작, 끝) 위치 — 안에 div 가 겹쳐 있어도 짝을 맞춰 찾음"""
    m = re.search(r'<div class="art-body[^"]*" id="artBody">\n?', s)
    a = m.end(); depth = 1; i = a
    for t in re.finditer(r"<(/?)div\b[^>]*>", s[a:]):
        depth += -1 if t.group(1) else 1
        if depth == 0:
            return a, a + t.start()
    raise ValueError("본문 끝을 못 찾음")


def board_of(s):
    m = re.search(r'<ol class="crumbs"[^>]*>.*?<a href="\.\./(?!index\.)([a-z]+)\.html">', s, re.S)
    return m.group(1) if m else None


def list_li(lst, aid):
    m = re.search(r'\n[ \t]*<li (?:data-off )?data-sub="[^"]*"(?: class="no-thumb")?><a href="news/%s\.html">.*?</li>' % aid, lst, re.S)
    return m


def recount(lst):
    n = len(re.findall(r"<li data-sub=", lst))
    lst = re.sub(r'(<p class="page-count">총 <b>)[0-9,]+', lambda m: m.group(1) + f"{n:,}", lst)
    return re.sub(r'(<p class="list-note">전체 · )[0-9,]+', lambda m: m.group(1) + f"{n:,}", lst)


def pages_linking(aid):
    pat = f'news/{aid}.html"'
    out = []
    for f in glob.glob("*.html") + glob.glob("news/*.html"):
        if f == f"news/{aid}.html": continue
        if pat in rd(f): out.append(f)
    return out


def hidden_ids():
    try: return json.load(open("data/hidden.json", encoding="utf-8"))["ids"]
    except Exception: return []


def set_hidden(ids):
    wr("data/hidden.json", json.dumps({"ids": sorted(set(ids), key=int)}, ensure_ascii=False) + "\n")


# ---------------- 첫 화면에서 빼기 (숨김·삭제 때) ----------------
def visible_items(board, skip):
    lst = rd(f"{board}.html")
    return [n for n in re.findall(r'<li data-sub="[^"]*"(?: class="no-thumb")?><a href="news/(\d+)\.html">', lst) if n not in skip]


def info(aid):
    s = rd(f"news/{aid}.html")
    a, b = body_span(s)
    body = s[a:b]
    m = re.search(r'src="(/news/(?:photo|thumbnail)/[^"]+)"', body)
    board = board_of(s)
    lst = rd(f"{board}.html") if board else ""
    li = list_li(lst, aid)
    th = re.search(r'<img src="([^"]+)"', li.group(0)) if li else None
    title = re.search(r'<h1 class="art-title">(.*?)</h1>', s, re.S).group(1)
    date = re.search(r"입력 \d{4}\.(\d\d\.\d\d)", s)
    return {"href": f"news/{aid}.html", "title": title, "photo": m.group(1) if m else (th.group(1) if th else ""),
            "thumb": th.group(1) if th else (m.group(1) if m else ""), "summary": text_of(body)[:230],
            "date": date.group(1) if date else "", "board": board}


def drop_from_index(aid):
    ix = rd("index.html"); changed = False
    skip = set(hidden_ids()) | {str(aid)}
    # 시계 둘레 카드
    m = re.search(r'<a class="ring-card" style="[^"]*" href="([a-z]+)\.html" data-article="news/%s\.html"[^\n]*?</a>' % aid, ix)
    if m:
        board = m.group(1)
        nxt = next((n for n in visible_items(board, skip) if info(n)["photo"]), None)
        if nxt:
            i = info(nxt); t = attr(html.unescape(i["title"]))
            new = re.sub(r'data-article="[^"]*" data-theme="([^"]*)" data-date="[^"]*" data-title="[^"]*"><img src="[^"]*" alt="[^"]*">',
                         lambda k: f'data-article="news/{nxt}.html" data-theme="{k.group(1)}" data-date="{i["date"]}" data-title="{t}"><img src="{i["photo"]}" alt="{k.group(1)} 최신 기사: {t}">',
                         m.group(0), count=1)
            ix = ix.replace(m.group(0), new); changed = True
            cj = json.load(open("data/intro-cards.json", encoding="utf-8"))
            for c in cj["cards"]:
                if c["article"] == f"news/{aid}.html":
                    c.update(id=nxt, date=i["date"], title=html.unescape(i["title"]), img=i["photo"], article=f"news/{nxt}.html")
            wr("data/intro-cards.json", json.dumps(cj, ensure_ascii=False, indent=1) + "\n")
    # 병원뉴스 칸 (큰 기사 1 + 작은 기사 2 + 목록 5)
    a = ix.index('<div class="news-top">'); b = ix.index("</ul>", ix.index('<ul class="headlines headlines--thumb">', a)) + 5
    blk = ix[a:b]
    ids = re.findall(r'<a href="news/(\d+)\.html">', blk)
    if str(aid) in ids:
        ids = [n for n in ids if n != str(aid) and os.path.exists(f"news/{n}.html")]
        for n in visible_items("hospital", skip):
            if len(ids) >= 8: break
            if n not in ids: ids.append(n)
        it = [info(n) for n in ids[:8]]
        sm = lambda c: (f'\n          <article class="card"><a href="{c["href"]}">\n            <figure><img src="{c["photo"]}" alt="" width="500" height="333" loading="lazy"></figure>\n            <h3>{c["title"]}</h3></a></article>')
        new = ('<div class="news-top">'
               f'\n          <article class="card card--big"><a href="{it[0]["href"]}">\n            <figure><img src="{it[0]["photo"]}" alt="" width="500" height="333"></figure>'
               f'\n            <h3>{it[0]["title"]}</h3>\n            <p class="card-sum">{esc(it[0]["summary"])}</p></a></article>'
               + sm(it[1]) + sm(it[2]) + '\n        </div>\n        <ul class="headlines headlines--thumb">'
               + "".join(f'\n          <li><a href="{c["href"]}"><img src="{c["thumb"]}" alt="" width="150" height="100" loading="lazy"><span>{c["title"]}</span></a></li>' for c in it[3:8])
               + "\n        </ul>")
        ix = ix[:a] + new + ix[b:]; changed = True
    if changed: wr("index.html", ix)


# ---------------- 일 ----------------
def job_create(j, n):
    board = j["board"]
    if board not in BOARDS: raise ValueError("게시판이 없습니다: " + board)
    nums = [int(f[:-5]) for f in os.listdir("news") if re.fullmatch(r"\d+\.html", f)]
    aid = max(nums + [21706]) + 1
    body = save_images(clean(j["html"]), j.get("images") or {}, aid)
    spec = {"board": board, "reporter": j["reporter"].strip(), "title": j["title"].strip(),
            "subs": [s.strip() for s in j.get("subs", []) if s.strip()], "id": aid, "body_html": body,
            "sub": (j.get("sub") or "").strip()}
    p = f"/tmp/admin-job-{n}.json"
    json.dump(spec, open(p, "w", encoding="utf-8"), ensure_ascii=False)
    subprocess.run([sys.executable, ".github/scripts/new_article.py", p], check=True, env={**os.environ, "NT_SKIP_BEST": "1"})
    return f"기사 등록 {aid} {spec['title']}"


def job_edit(j, n):
    aid = str(int(j["id"])); page = f"news/{aid}.html"
    s = rd(page)
    old_title = re.search(r'<h1 class="art-title">(.*?)</h1>', s, re.S).group(1)
    a, b = body_span(s)
    old_body = s[a:b]
    body = save_images(clean(j["html"]), j.get("images") or {}, aid)
    title = esc(j["title"].strip()); when = now()
    s = s[:a] + body + "\n        " + s[b:].lstrip(" \n")
    s = re.sub(r'<h1 class="art-title">.*?</h1>', lambda m: f'<h1 class="art-title">{title}</h1>', s, count=1, flags=re.S)
    subs = "".join(f"\n            <li>{esc(x.strip())}</li>" for x in j.get("subs", []) if x.strip())
    s = re.sub(r'<ul class="art-sub">.*?</ul>', lambda m: f'<ul class="art-sub">{subs}\n          </ul>', s, count=1, flags=re.S)
    s = re.sub(r'(<p class="byline"><b>)[^<]*(</b>)', lambda m: m.group(1) + esc(j["reporter"].strip()) + m.group(2), s, count=1)
    s = re.sub(r'\s*<span class="upd">[^<]*</span>', "", s, count=1)
    s = re.sub(r'(<p class="byline"><b>[^<]*</b><span>입력 [^<]*</span>)', lambda m: m.group(1) + f'<span class="upd">수정 {when}</span>', s, count=1)
    s = re.sub(r"<title>.*?</title>", lambda m: f"<title>{title} | 간호사타임즈</title>", s, count=1, flags=re.S)
    for k in ("og:title", "twitter:title"):
        s = re.sub(rf'(<meta (?:property|name)="{k}" content=")[^"]*', lambda m: m.group(1) + attr(j["title"].strip()), s)
    board = board_of(s)
    if "sub" in j:      # 소분류 바꾸기 (위치 표시 셋째 칸 + 목록의 data-sub)
        sub = (j.get("sub") or "").strip()
        third = f'<li><a href="../{board}.html?sub={attr(sub)}">{esc(sub)}</a></li>' if sub else ""
        s = re.sub(r'(<ol class="crumbs"[^>]*><li>.*?</li><li>.*?</li>)(?:<li>.*?</li>)?(</ol>)', lambda m: m.group(1) + third + m.group(2), s, count=1)
    wr(page, s)

    summary = text_of(body)[:190]
    photo, old_photo = first_photo(body), first_photo(old_body)
    board = board_of(s)
    lst = rd(f"{board}.html"); li = list_li(lst, aid)
    old_th = new_th = None
    if li:
        t = li.group(0)
        old_th = re.search(r'<img src="([^"]+)"', t)
        t = re.sub(r"<h2>.*?</h2>", lambda m: f"<h2>{title}</h2>", t, count=1, flags=re.S)
        if "sub" in j: t = re.sub(r'data-sub="[^"]*"', f'data-sub="{attr((j.get("sub") or "").strip())}"', t, count=1)
        t = re.sub(r"(</h2>\s*<p>).*?(</p>)", lambda m: m.group(1) + esc(summary) + m.group(2), t, count=1, flags=re.S)
        t = re.sub(r'(<p class="byline">)[^<]*', lambda m: m.group(1) + esc(j["reporter"].strip()), t, count=1)
        if photo and photo != old_photo:
            th = make_thumb(photo, aid)
            if th:
                if "<img " in t: t = re.sub(r'<img src="[^"]*"', f'<img src="{th}"', t, count=1)
                else:
                    t = t.replace(' class="no-thumb"', "").replace(f'<a href="news/{aid}.html">', f'<a href="news/{aid}.html">\n            <img src="{th}" alt="" width="300" height="200">', 1)
        wr(f"{board}.html", lst.replace(li.group(0), t))
        new_th = re.search(r'<img src="([^"]+)"', t)
    if photo and old_photo and photo != old_photo:     # 첫 화면 카드 사진도 바꿈
        for f in ("index.html", "data/intro-cards.json"):
            x = rd(f); y = x.replace(f'"{old_photo}"', f'"{photo}"')
            if old_th and new_th: y = y.replace(f'"{old_th.group(1)}"', f'"{new_th.group(1)}"')
            if y != x: wr(f, y)
    # 다른 곳(첫 화면, 다른 기사 목록)의 제목
    if title != old_title:
        for f in pages_linking(aid):
            x = rd(f)
            y = x.replace(f">{old_title}<", f">{title}<").replace(f"</small>{old_title}</a>", f"</small>{title}</a>")
            y = y.replace(f'data-title="{attr(html.unescape(old_title))}"', f'data-title="{attr(j["title"].strip())}"')
            y = y.replace(f'최신 기사: {attr(html.unescape(old_title))}"', f'최신 기사: {attr(j["title"].strip())}"')
            if y != x: wr(f, y)
        cj = json.load(open("data/intro-cards.json", encoding="utf-8"))
        for c in cj["cards"]:
            if c["article"] == f"news/{aid}.html": c["title"] = j["title"].strip()
        wr("data/intro-cards.json", json.dumps(cj, ensure_ascii=False, indent=1) + "\n")
    gone = set(re.findall(r'src="(/news/photo/[^"]+)"', old_body)) - set(re.findall(r'src="(/news/photo/[^"]+)"', body))
    if old_th and new_th and old_th.group(1) != new_th.group(1): gone.add(old_th.group(1))
    drop_unused_photos(gone)
    return f"기사 수정 {aid} {j['title'].strip()}"


def drop_unused_photos(cands):
    cands = {p for p in cands if p.startswith(("/news/photo/", "/news/thumbnail/")) and os.path.exists("." + p)}
    if not cands: return
    alltext = "".join(rd(f) for f in glob.glob("*.html") + glob.glob("news/*.html") + glob.glob("data/*.json"))
    for p in cands:
        if p not in alltext: os.remove("." + p)


def job_hide(j, n, off=True):
    aid = str(int(j["id"])); page = f"news/{aid}.html"
    s = rd(page); board = board_of(s)
    lst = rd(f"{board}.html"); li = list_li(lst, aid)
    if li:
        t = li.group(0)
        t = t.replace("<li data-off data-sub=", "<li data-sub=")
        if off: t = t.replace("<li data-sub=", "<li data-off data-sub=")
        wr(f"{board}.html", recount(lst.replace(li.group(0), t)))
    s = re.sub(r'\n  <meta name="robots" content="noindex">', "", s)
    s = s.replace('<main id="top" data-hidden>', '<main id="top">')
    ids = [i for i in hidden_ids() if i != aid]
    if off:
        s = s.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n  <meta name="robots" content="noindex">', 1)
        s = s.replace('<main id="top">', '<main id="top" data-hidden>', 1)
        ids.append(aid)
    wr(page, s); set_hidden(ids)
    if off: drop_from_index(aid)
    title = html.unescape(re.search(r'<h1 class="art-title">(.*?)</h1>', s, re.S).group(1))
    return f"기사 {'미공개' if off else '공개'} {aid} {title}"


def job_delete(j, n):
    aid = str(int(j["id"])); page = f"news/{aid}.html"
    s = rd(page)
    title = html.unescape(re.search(r'<h1 class="art-title">(.*?)</h1>', s, re.S).group(1))
    photos = set(re.findall(r'src="(/news/(?:photo|thumbnail)/[^"]+)"', s))
    board = board_of(s)
    li = list_li(rd(f"{board}.html"), aid)
    if li: photos |= set(re.findall(r'src="(/news/(?:photo|thumbnail)/[^"]+)"', li.group(0)))
    set_hidden([i for i in hidden_ids() if i != aid])
    drop_from_index(aid)
    os.remove(page)
    # 이 기사 앞뒤 기사의 이전/다음 잇기: 지운 기사의 이전·다음을 서로 연결
    nav = re.search(r'<nav class="art-nav"[^>]*>(.*?)</nav>', s, re.S)
    prev = re.search(r'<a href="\.\./news/(\d+)\.html"><small>이전 기사</small>(.*?)</a>', nav.group(1), re.S) if nav else None
    nxt = re.search(r'<a href="\.\./news/(\d+)\.html"><small>다음 기사</small>(.*?)</a>', nav.group(1), re.S) if nav else None
    for f in pages_linking(aid):
        x = rd(f); y = x
        y = re.sub(r'\n\s*<li (?:data-off )?data-sub=[^>]*><a href="news/%s\.html">.*?</li>' % aid, "", y, flags=re.S)
        y = re.sub(r'\n[ \t]*<li><a href="(?:\.\./)?news/%s\.html">[^\n]*</li>' % aid, "", y)
        if nxt and f == f"news/{prev.group(1) if prev else ''}.html":
            y = re.sub(r'<a href="\.\./news/%s\.html"><small>다음 기사</small>.*?</a>' % aid,
                       f'<a href="../news/{nxt.group(1)}.html"><small>다음 기사</small>{nxt.group(2)}</a>', y, flags=re.S)
        elif prev and f == f"news/{nxt.group(1) if nxt else ''}.html":
            y = re.sub(r'<a href="\.\./news/%s\.html"><small>이전 기사</small>.*?</a>' % aid,
                       f'<a href="../news/{prev.group(1)}.html"><small>이전 기사</small>{prev.group(2)}</a>', y, flags=re.S)
        y = re.sub(r'\n[ \t]*<a href="\.\./news/%s\.html"><small>[^\n]*</a>' % aid, "", y)
        if f == f"{board}.html": y = recount(y)
        if y != x: wr(f, y)
    drop_unused_photos({p for p in photos})
    return f"기사 삭제 {aid} {title}"


JOBS = {"create": job_create, "edit": job_edit, "hide": job_hide, "delete": job_delete,
        "show": lambda j, n: job_hide(j, n, off=False)}

if __name__ == "__main__":
    done, failed = [], []
    for n, f in enumerate(sorted(glob.glob("admin-queue/*.json"))):
        try:
            j = json.load(open(f, encoding="utf-8"))
            done.append(JOBS[j["action"]](j, n))
        except Exception as e:  # 한 건이 잘못돼도 나머지는 처리
            import traceback; traceback.print_exc()
            failed.append(f"{os.path.basename(f)}: {e}")
        os.remove(f)
    if done:      # 많이 본 기사 다시 채우기
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import best_list
        print("많이 본 기사 바뀐 페이지:", best_list.update())
        try:      # 주간 채용공고가 새로 올라왔거나 고쳐졌으면 첫 화면 달력·널스채용 바로가기 배너도 그 기사로
            import jobcal
            aid = jobcal.latest_jobs_article()
            ix = open("index.html", encoding="utf-8").read()
            if any(f'"{aid}"' in d or f"{aid} " in d or str(aid) in d for d in done) or f"news/{aid}.html" not in ix:
                jobcal.sys.argv = ["jobcal.py", str(aid)]; jobcal.main()
        except BaseException as e:
            print("채용 달력 갱신 못 함:", e)
    print("\n".join(done))
    if failed: print("처리 못 함:\n" + "\n".join(failed))
    msg = re.sub(r"\s+", " ", ("관리자: " + " / ".join(done))[:200] if done else "관리자: 접수 처리")
    open(os.environ.get("GITHUB_OUTPUT", "/dev/null"), "a").write(f"msg={msg}\nfailed={len(failed)}\n")
