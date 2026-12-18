"""대학뉴스 자동 등록 도우미 (평일 13시, 예약 작업에서 Claude 가 씀)

  python3 univnews.py holiday            # 오늘이 공휴일·주말이면 1 로 끝남 (그날은 안 올림)
  python3 univnews.py collect --board hospital --days 1   # 병원뉴스 후보 (기본은 대학뉴스, 7일)
  python3 univnews.py collect            # 지난 7일 구글 뉴스에서 간호학과 뉴스 모아 $WORK/univ_cands.json (원문·사진 포함)
  python3 univnews.py rate 새글.txt 원문.txt   # 카피율(인용문 문단 빼고) 계산
  python3 univnews.py post 기사들.json    # 리라이팅한 기사들을 대학뉴스에 올리고 posted.json 에 원문 주소 기록

규칙(대표 지정 2026-12-15)
- 지난 일주일 안에 공개된 대학 간호학과 뉴스, 있는 만큼 모두
- 다른 언론사 기사·보도자료는 그대로 옮기지 않고 리라이팅, 카피율 60% 이하(인용문 문단 제외)
- 인용문(“…”라며/…고 말했다 같은 따옴표 말)은 고치지 않고 그대로
- 사진은 기사에 나온 대학(기관) 홈페이지에서 찾은 것만, 캡션 '출처=○○대학교'. 언론사 사진은 출처를 달아도 금지. 못 찾으면 그 대학(기관) 정식 홈페이지 로고를 받아 씀(로고는 출처 표기 없음)
- 병원뉴스: 대학뉴스가 아닌, 간호사·간호인이 관심 가질 정책·의료·학술·병원 보도자료를 전부. 평일 10시·15시. 규칙은 대학뉴스와 같음
- 공휴일에는 대학뉴스·병원뉴스 모두 안 올림
- 기자명 '간호사타임즈', 평일 월~금 13시 등록, 등록 뒤 채팅에 원문 링크 보고
"""
import datetime, time, email.utils, html, json, os, re, subprocess, sys, tempfile, urllib.parse, urllib.request
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
WORK = os.environ.get("WORK", tempfile.gettempdir())
KST = datetime.timezone(datetime.timedelta(hours=9))
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
QUERIES = {"university": ["간호학과", "간호대학", "간호대 학생", "간호학부"],
           "hospital": ["간호사 OR 간호협회 OR 간호법 OR 간호인력 OR 간호계",
                        "간호부 OR 간호정책 OR 간호연구 OR 환자안전 OR 의료기관인증 OR 보건의료정책"]}
POSTED = os.path.join(HERE, "posted.json")
QUOTE = re.compile(r'[“"].{4,}?[”"]\s*(라며|며|라고|고|이라고|라는|라 ?말|라고 ?밝|라고 ?전|고 ?말|고 ?밝|고 ?전|고 ?강조|고 ?덧붙)')


def words(t):
    return re.findall(r"[0-9A-Za-z가-힣]+", t)


def jacc(a, b):
    a, b = set(words(a)), set(words(b))
    return len(a & b) / max(1, len(a | b))


def univ_of(t):
    m = re.search(r"([가-힣]{2,}(?:대학교|대학|대|보건대|간호대))(?=\s|,|·|’|'|\b)", t)
    return m.group(1).replace("대학교", "대").replace("대학", "대") if m else ""


def gnews(board="university", days=7):
    items = []
    for q in QUERIES[board]:
        u = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": f"{q} when:{days}d", "hl": "ko", "gl": "KR", "ceid": "KR:ko"})
        for k in range(4):
            try:
                r = ET.fromstring(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=30).read()); break
            except Exception as e:
                print("구글 뉴스 다시 시도:", e); time.sleep(30 * (k + 1))
        else:
            continue
        time.sleep(3)
        for it in r.findall(".//item"):
            t = re.sub(r"\s+-\s+[^-]+$", "", it.findtext("title") or "").strip()
            d = email.utils.parsedate_to_datetime(it.findtext("pubDate")).astimezone(KST)
            items.append(dict(title=t, source=it.findtext("source") or "", gurl=it.findtext("link"), date=d.strftime("%Y-%m-%d %H:%M")))
    return items


def nursing(t, board="university"):
    if re.search(r"간호조무|간호사 ?채용|모집 공고|입시|수시|정시|경쟁률", t): return False
    if board == "university": return bool(re.search(r"간호", t))
    return not re.search(r"간호학과|간호대학|간호학부|간호대 ", t)     # 대학 간호학과 소식은 대학뉴스 몫


def posted_titles():
    out = []
    for b in ("university", "hospital"):
        s = open(os.path.join(ROOT, f"{b}.html"), encoding="utf-8").read()
        out += [html.unescape(t) for t in re.findall(r"<h2>(.*?)</h2>", s)[:300]]
    return out


def resolve(urls):
    """구글 뉴스 링크 → 실제 기사 주소, 본문 글, 대표 사진 (브라우저로 열어 봄)"""
    js = r"""
const {chromium}=require('playwright');(async()=>{const urls=JSON.parse(process.argv[2]);const b=await chromium.launch();const out={};
const c=await b.newContext({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',locale:'ko-KR'});
for(const u of urls){const p=await c.newPage();try{
 await Promise.race([p.goto(u,{waitUntil:'domcontentloaded',timeout:30000}),new Promise(r=>setTimeout(r,35000))]);
 for(let i=0;i<20&&p.url().includes('news.google.com');i++) await p.waitForTimeout(500);
 await p.waitForTimeout(1500);
 const r=await p.evaluate(()=>{const og=(n)=>{const m=document.querySelector(`meta[property="${n}"],meta[name="${n}"]`);return m?m.content:''};
  let best=null,bs=0;document.querySelectorAll('article,div,section,td').forEach(e=>{const ps=e.querySelectorAll(':scope > p, :scope > div > p').length;const t=(e.innerText||'').length;const sc=ps*200+Math.min(t,6000)*(e.tagName==='ARTICLE'?1.5:1)-(e.querySelectorAll('a').length*40);if(t>300&&sc>bs){bs=sc;best=e}});
  const imgs=best?[...best.querySelectorAll('img')].map(i=>({src:i.currentSrc||i.src,w:i.naturalWidth,alt:i.alt,cap:(i.closest('figure')&&i.closest('figure').innerText)||''})).filter(i=>i.w>=300):[];
  return {title:og('og:title')||document.title,image:og('og:image'),text:best?best.innerText:'',imgs:imgs.slice(0,4)}});
 out[u]=Object.assign({url:p.url()},r);}catch(e){out[u]={url:p.url(),error:String(e)}}await p.close();}
console.log(JSON.stringify(out));await b.close()})();"""
    f = os.path.join(WORK, "univ_resolve.js"); open(f, "w").write(js)
    r = subprocess.run(["node", f, json.dumps(urls)], capture_output=True, text=True, timeout=60 * len(urls) + 60)
    return json.loads(r.stdout or "{}")


def collect(board="university", days=7):
    done = json.load(open(POSTED, encoding="utf-8")) if os.path.exists(POSTED) else []
    done_urls = {u for d in done for u in d.get("sources", [])}
    old = posted_titles() + [d["title"] for d in done]
    seen, groups = set(), []
    for it in sorted(gnews(board, days), key=lambda x: x["date"], reverse=True):
        if it["gurl"] in seen or not nursing(it["title"], board): continue
        seen.add(it["gurl"])
        if any(jacc(it["title"], t) > 0.45 for t in old): continue          # 이미 올린 소식
        u = univ_of(it["title"])
        g = next((g for g in groups if (u and u == g["univ"] and jacc(it["title"], g["items"][0]["title"]) > 0.2)
                  or jacc(it["title"], g["items"][0]["title"]) > 0.5), None)
        if g: g["items"].append(it)
        else: groups.append(dict(univ=u, items=[it]))
    # 묶음마다 원문 2개까지 열어 봄
    urls = [i["gurl"] for g in groups for i in g["items"][:2]]
    R = resolve(urls)
    for g in groups:
        for i in g["items"]:
            res = R.get(i["gurl"], {})
            if "news.google.com" in res.get("url", "") or res.get("title", "").startswith("Sorry"):
                res = {}                                   # 구글이 막아 못 연 것: RSS 제목은 그대로 둠
            res.pop("title", None)
            i.update(res)
        g["items"] = [i for i in g["items"] if i.get("url", "").startswith("http") and i["url"] not in done_urls] or g["items"]
    out = os.path.join(WORK, f"{board}_cands.json")
    json.dump(groups, open(out, "w"), ensure_ascii=False, indent=1)
    for n, g in enumerate(groups):
        print(f"{n:2d} [{g['univ'] or '?'}] {g['items'][0]['title']}  ({len(g['items'])}곳, {g['items'][0]['date']})")
    print(f"\n묶음 {len(groups)}개 → {out}")


def rate(new, src):
    """카피율: 새 글(인용문 문단 뺌)의 어절 4개 묶음 가운데 원문에 그대로 있는 비율(%)"""
    paras = [p for p in re.split(r"\n+", new) if p.strip() and not QUOTE.search(p)]
    w = words(" ".join(paras)); s = words(src)
    grams = lambda x: [" ".join(x[i:i + 4]) for i in range(len(x) - 3)]
    g, sg = grams(w), set(grams(s))
    return round(100 * sum(1 for x in g if x in sg) / max(1, len(g)), 1)


BOOKS = os.path.join(ROOT, ".github", "weekly_jobs", "books")
BOOK_URL = "https://fornursebook.com/product/detail.html?product_no={}&amp;cate_no=123&amp;display_group=1"


def download(url, tries=3):
    """기관 사진·로고 받기. 보안 인증서가 만료된 기관(예: 간호협회)은 http 로 다시, 잠깐 끊기면 다시 시도"""
    urls = [url] + ([("http://" + url[8:])] if url.startswith("https://") else [])
    last = None
    for u in urls:
        for k in range(tries):
            try:
                req = urllib.request.Request(u, headers={**UA, "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                                                         "Accept-Language": "ko-KR,ko;q=0.9",
                                                         "Referer": urllib.parse.urlsplit(u)._replace(path="/", query="").geturl()})
                return urllib.request.urlopen(req, timeout=30).read()
            except Exception as e:
                last = e; time.sleep(3 * (k + 1))
    raise RuntimeError(f"사진을 못 받음(해외 접속 차단일 수 있음): {url} — {last}")


def add_book(aid, product_no):
    """기사 본문 맨 아래에 포널스 도서 배너(공식몰 상품 링크)를 붙임. 이미 붙어 있으면 바꿈"""
    from PIL import Image
    B = {str(b["product_no"]): b for b in json.load(open(os.path.join(BOOKS, "books.json"), encoding="utf-8"))}
    b = B[str(product_no)]
    page = os.path.join(ROOT, "news", f"{aid}.html"); s = open(page, encoding="utf-8").read()
    ym = re.search(r"/news/photo/(\d{6})/", s); ym = ym.group(1) if ym else datetime.datetime.now(KST).strftime("%Y%m")
    os.makedirs(os.path.join(ROOT, "news", "photo", ym), exist_ok=True)
    im = Image.open(os.path.join(BOOKS, b["file"])).convert("RGB")
    out = f"news/photo/{ym}/{aid}_book.jpg"; im.save(os.path.join(ROOT, out), quality=88, optimize=True, progressive=True)
    h = round(im.height * 600 / im.width)
    fig = (f'<figure class="book-banner"><a href="{BOOK_URL.format(b["product_no"])}" target="_blank" rel="noopener">'
           f'<img loading="lazy" alt="{html.escape(b["title"])}" height="{h}" src="/{out}" width="600" /></a>\n<figcaption></figcaption>\n</figure>\n')
    s = re.sub(r'<figure class="book-banner">.*?</figure>\n', "", s, flags=re.S)
    i = s.index('<div class="art-body art-body--cms" id="artBody">'); j = s.index("        </div>", i)
    s = s[:j] + fig + s[j:]
    open(page, "w", encoding="utf-8").write(s)
    return b["title"]


def hide(ids):
    """병원·대학뉴스: 사진(또는 로고)까지 들어간 기사는 바로 공개, 사진을 못 넣은 기사만 미공개 → 담당자가 사진 넣고 공개 (대표 지시 2026-12-16)"""
    q = os.path.join(ROOT, "admin-queue"); os.makedirs(q, exist_ok=True)
    for i in ids: json.dump({"action": "hide", "id": str(i)}, open(os.path.join(q, f"hide{i}.json"), "w"))
    subprocess.run([sys.executable, ".github/scripts/admin_jobs.py"], check=True, cwd=ROOT, capture_output=True)


def post(path):
    arts = json.load(open(path, encoding="utf-8"))
    done = json.load(open(POSTED, encoding="utf-8")) if os.path.exists(POSTED) else []
    os.chdir(ROOT)
    new_ids = []
    for a in arts:
        r = rate("\n".join(a["body"]), a["source_text"])
        if r > 60: sys.exit(f"카피율 {r}% — 60% 넘음, 다시 고쳐 쓸 것: {a['title']}")
        spec = {"board": a.get("board", "university"), "sub": "", "reporter": "간호사타임즈", "title": a["title"],
                "subs": a.get("subs", []), "body": a["body"], "time": a.get("time")}
        if a.get("photo"):
            # 사진은 대학(또는 해당 기관) 홈페이지 것만. 언론사 사진은 출처를 달아도 안 됨
            host = lambda u: urllib.parse.urlparse(u).netloc.lower().removeprefix("www.")
            if host(a["photo"]) in {host(u) for u in a["sources"]}:
                sys.exit(f"언론사 사진은 못 씀: {a['photo']}")
            if a.get("logo"):
                a["caption"] = ""          # 로고는 출처 없이
            elif not re.fullmatch(r"출처=\S.*", a.get("caption", "")):
                sys.exit(f"사진 캡션은 '출처=○○대학교' 꼴이어야 함: {a['title']}")
            p = os.path.join(WORK, f"univ_{len(done)}.jpg")
            open(p, "wb").write(download(a["photo"]))
            if a.get("logo"):              # 로고: 흰 바탕 가운데에 놓아 600x400 (목록 사진에서 잘리지 않게)
                from PIL import Image
                p2 = p[:-4] + "_logo.jpg"; logo_canvas(Image.open(p)).save(p2, quality=92); p = p2
            spec.update(photo=p, caption=a.get("caption", ""))
        f = os.path.join(WORK, "univ_spec.json"); json.dump(spec, open(f, "w"), ensure_ascii=False)
        out = subprocess.run([sys.executable, ".github/scripts/new_article.py", f], check=True, capture_output=True, text=True).stdout
        aid = json.loads(out.strip().splitlines()[0])["id"]
        done.append(dict(id=aid, board=spec["board"], title=a["title"], sources=a["sources"], rate=r, date=datetime.datetime.now(KST).strftime("%Y-%m-%d")))
        json.dump(done, open(POSTED, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        bk = add_book(aid, a["book"]) if a.get("book") else "없음"
        if not a.get("photo"): new_ids.append(aid)       # 사진(또는 로고)을 못 넣은 기사만 미공개
        print(f"{aid} 카피율 {r}% {a['title']}  ← {' , '.join(a['sources'])}  [도서: {bk}]")
    if new_ids and "--public" not in sys.argv: hide(new_ids); print("사진이 없어 미공개로 올림:", new_ids)


def logo_canvas(im):
    """로고를 600x400 흰 바탕 가운데에. 로고 둘레 빈 여백은 잘라내고, 어느 로고든 보이는 넓이가 비슷하게 맞춤"""
    from PIL import Image, ImageChops
    im = im.convert("RGBA")
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
    flat = Image.alpha_composite(bg, im).convert("RGB")
    diff = ImageChops.difference(flat, Image.new("RGB", im.size, "white")).convert("L").point(lambda v: 255 if v > 18 else 0)
    box = diff.getbbox()
    if box: im = im.crop(box)
    AREA, MAXW, MAXH = 30000, 400, 190         # 넓이 기준(정사각 로고면 약 173x173)
    r = (AREA / (im.width * im.height)) ** 0.5
    r = min(r, MAXW / im.width, MAXH / im.height)
    im = im.resize((max(1, round(im.width * r)), max(1, round(im.height * r))), Image.LANCZOS)
    out = Image.new("RGB", (600, 400), "white")
    out.paste(im, ((600 - im.width) // 2, (400 - im.height) // 2), im)
    return out


def holiday():
    """오늘(한국)이 주말·공휴일이면 이름을 찍고 1, 아니면 0 으로 끝남"""
    try: import holidays
    except ImportError:
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", "holidays"], check=True); import holidays
    d = datetime.datetime.now(KST).date()
    name = holidays.KR(years=d.year).get(d) or ("주말" if d.weekday() >= 5 else "")
    print(f"{d} {name or '평일'}"); sys.exit(1 if name else 0)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    opt = lambda k, d: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
    if cmd == "collect": collect(opt("--board", "university"), int(opt("--days", 7)))
    elif cmd == "holiday": holiday()
    elif cmd == "rate": print(rate(open(sys.argv[2]).read(), open(sys.argv[3]).read()), "%")
    elif cmd == "post": post(sys.argv[2])
    elif cmd == "book": print(add_book(sys.argv[2], sys.argv[3]))      # book 기사번호 상품번호
    else: print(__doc__)
