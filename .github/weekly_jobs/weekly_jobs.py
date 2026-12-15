"""널스채용 주간 채용공고 만들기 (매주 월요일)

사용:
  python3 .github/weekly_jobs/weekly_jobs.py --label "2026년 12월 4주" \
      [--new-banner 신규배너.jpg --career-banner 경력배너.jpg] [--dry]
      (배너를 안 주면 banners/{주차}-신규.jpg 를 쓰고, 그것도 없으면 지난주 배너로 임시 배너를 만듦)

하는 일 (대표가 2026-12-15 정한 기준)
1. 널스링크 채용달력(api.nurse-link.co.kr) 에서 지금 접수 중인 공고를 모두 읽음
2. 상급종합·종합병원 공고 위주 + 보건관리자 등 탈임상 최대 10건, 신규·경력 각 최대 60건(최소 30건)
   - 신규 표에는 졸업예정자 대상 '신규간호사' 공채를 먼저 넣음
   - 간호조무사·교육과정 공고는 뺌
3. 병원명 링크는 널스링크 주소가 아니라 '홈페이지 지원' 최종 주소. 그 주소를 실제 브라우저로 열어
   '마감되었습니다' 등이 보이면 뺌 (사람인 조기마감 포함)
4. 순서: [신규 배너][도서 배너][신규 표][경력 배너][도서 배너][경력 표][도서 배너]
   도서 배너는 books/books.json 에서 지난주와 겹치지 않게 차례로 3개, 포널스 공식몰 링크
5. new_article.py 로 기사 등록, jobcal.py 로 첫 화면 달력 갱신 (커밋·푸시는 따로)
필요: 인터넷 '모든 사이트 허용'(병원·사람인 등 최종 링크 확인), Playwright(chromium)
"""
import argparse, datetime, html, json, os, re, subprocess, sys, time, urllib.request
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
os.chdir(ROOT)
KST = datetime.timezone(datetime.timedelta(hours=9))
WD = "월화수목금토일"
HOS = {"상급종합병원", "종합병원"}
OFF = {"보건관리자", "산업간호사"}
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36"
WORK = os.environ.get("NT_WORK", "/tmp/nt_weekly_jobs")
os.makedirs(WORK, exist_ok=True)


# ---------- 1. 널스링크 ----------
def gql(q, v):
    req = urllib.request.Request("https://api.nurse-link.co.kr/graphql", json.dumps({"query": q, "variables": v}).encode(),
                                 {"content-type": "application/json", "origin": "https://nurse-link.co.kr", "user-agent": UA})
    return json.load(urllib.request.urlopen(req, timeout=60))


def fetch_open():
    Q = '''query($f: ActivityFilter, $p: PaginationArgs){ activities(filterBy:$f, pagination:$p){ totalCount nodes { id title organizationName
     organizationType{name} qualification{careerType isExpectedGraduateAllowed}
     recruitInformations{ jobType name jobCategories{name} departments{name} }
     recruitProcedure{ applyEndDate applyType applyDetail } } } }'''
    out, page = [], 1
    while True:
        r = gql(Q, {"f": {"deadlineStatus": "OPEN"}, "p": {"page": page, "pageSize": 100}})
        if "errors" in r: sys.exit(f"널스링크 오류: {r['errors']}")
        a = r["data"]["activities"]; out += a["nodes"]
        if len(out) >= a["totalCount"] or not a["nodes"]: return out
        page += 1; time.sleep(0.4)


# ---------- 2. 고르기 ----------
STOP = r'(\d{4}년(도)?|채용\s*공고|채용|공고|모집|안내|공개|간호사|간호직|직원|계약직|정규직|임시직|대체인력|대체|휴직|육아|출산|\(.*?\)|\[.*?\]|상시|수시|신입|경력|추가|재공고|차|제\d+|\d+명|-|/|,|·)'


def cats(x): return {c["name"] for ri in x["recruitInformations"] for c in ri["jobCategories"]}


def label(x, off):
    if off: return "보건관리자"
    t = x["title"]
    if "신규간호사" in t.replace(" ", ""): return "신규간호사"
    for p in re.findall(r"\(([^()]{2,30})\)", re.sub(r"^\[.*?\]", "", t)):
        if re.search(r"졸업|계약|정규|임시|~|\d+/|명|모집|채용", p): continue
        p = re.sub(r"간호사$", "", p).strip()
        if p: return p.replace("신규 및", "신규/경력")
    ds = [d["name"] for ri in x["recruitInformations"] for d in ri["departments"] if d["name"] != "부서무관"]
    if ds: return "/".join(dict.fromkeys(ds))[:30]
    s = re.sub(r"\[.*?\]", "", t).replace(x["organizationName"], "")
    s = re.sub(STOP, " ", s); s = re.sub(r"\s+", " ", s).strip()
    return s if 2 <= len(s) <= 20 else ""


def candidates(A, today):
    rows = {"신규": {"hos": [], "off": []}, "경력": {"hos": [], "off": []}}
    seen = set()
    for x in A:
        rp = x["recruitProcedure"]
        end = None
        if rp["applyType"] == "NORMAL" and rp["applyEndDate"]:
            end = datetime.datetime.fromisoformat(rp["applyEndDate"].replace("Z", "+00:00")).astimezone(KST).date()
            if end < today: continue
        if re.search(r"향상과정|교육생|실습생|체험|설명회|캠프|조무사", x["title"]): continue
        url = (rp["applyDetail"] or "").strip()
        if not url.startswith("http") or "nurse-link" in url: continue
        ot = (x["organizationType"] or {}).get("name", "")
        c = cats(x)
        if ot in HOS and not (c and c <= {"간호조무사", "응급구조사", "피부관리사", "특수직"}): g = "hos"
        elif c & OFF and ot not in HOS: g = "off"
        else: continue
        if (x["organizationName"], url) in seen: continue
        seen.add((x["organizationName"], url))
        q = x["qualification"] or {}
        kind = "신규" if q.get("careerType") == "NO_CAREER_REQUIRED" else "경력"
        lb = label(x, g == "off")
        jt = {ri["jobType"] for ri in x["recruitInformations"]}
        rows[kind][g].append(dict(end=end.isoformat() if end else None, org=x["organizationName"],
                                  name=x["organizationName"] + (f"({lb})" if lb else ""), url=url, title=x["title"],
                                  emp="졸업예정자/기졸업자" if ("졸업예정" in x["title"] or q.get("isExpectedGraduateAllowed")) else "기졸업자",
                                  ctr="정규직" if "FULLTIME" in jt else "계약직"))
    for k in rows:
        for g in rows[k]: rows[k][g].sort(key=lambda r: r["end"] or "9999")
    return rows


def dedupe(rs):
    best = {}
    for r in rs:
        k = (r["org"], re.sub(r"전담|간호사|[\s()]", "", r["name"][len(r["org"]):]), r["end"], r["ctr"])
        if k not in best or ("saramin" in best[k]["url"] and "saramin" not in r["url"]): best[k] = r
    keep = {id(v) for v in best.values()}
    # 기관 이름만 다르게 두 번 올라온 같은 공고(예: 'OO의료재단 OO병원' / 'OO병원')
    out = []
    for r in rs:
        if id(r) not in keep: continue
        short = re.sub(r"\s", "", r["org"])
        if any(o is not r and o["end"] == r["end"] and o["name"].endswith(r["name"][len(r["org"]):]) and
               len(re.sub(r"\s", "", o["org"])) < len(short) and re.sub(r"\s", "", o["org"]) in short for o in rs if id(o) in keep):
            continue
        out.append(r)
    return out


# ---------- 3. 최종 링크 마감 확인 ----------
CHECK_JS = r"""
const { chromium } = require('playwright'); const fs = require('fs');
const [,, inF, outF] = process.argv; const urls = JSON.parse(fs.readFileSync(inF));
const out = fs.existsSync(outF) ? JSON.parse(fs.readFileSync(outF)) : {};
const RE = /마감되었습니다|마감된\s*(공고|채용)|채용이\s*마감|모집이\s*마감|접수가\s*마감|공고가\s*마감|지원이\s*마감|종료된\s*(공고|채용)|모집완료|채용완료|존재하지\s*않는\s*(공고|게시)|삭제된\s*(공고|게시)|이미\s*마감|공고가\s*종료|지원기간이\s*종료|접수기간이\s*종료|모집이\s*종료|채용이\s*종료/;
const LINE = /^(접수마감|모집마감|채용마감|마감|접수종료|모집종료|채용종료)$/m;
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({userAgent: '%UA%', locale: 'ko-KR', ignoreHTTPSErrors: true});
  await ctx.route('**/*', r => ['image','media','font','stylesheet'].includes(r.request().resourceType()) ? r.abort() : r.continue());
  const todo = urls.filter(u => !(u in out)); let i = 0;
  async function worker() {
    const p = await ctx.newPage();
    while (i < todo.length) {
      const u = todo[i++];
      try {
        const r = await Promise.race([p.goto(u, {waitUntil: 'domcontentloaded', timeout: 20000}), new Promise((_, j) => setTimeout(() => j(new Error('hang')), 30000))]);
        await p.waitForTimeout(1500);
        let t = await p.evaluate(() => document.body ? document.body.innerText : '');
        for (const f of p.frames()) if (f !== p.mainFrame()) { try { t += '\n' + await f.evaluate(() => document.body ? document.body.innerText : ''); } catch (e) {} }
        const m = t.match(RE) || t.match(LINE);
        out[u] = {st: r ? r.status() : 0, hit: m ? m[0] : ''};
      } catch (e) { out[u] = {st: 'ERR', hit: '', err: String(e).slice(0, 80)}; }
      fs.writeFileSync(outF, JSON.stringify(out));
    }
    await p.close();
  }
  await Promise.all([0, 1, 2, 3, 4, 5].map(worker));
  await b.close();
})();
""".replace("%UA%", UA)


def check(urls):
    js = os.path.join(WORK, "check.js"); inf = os.path.join(WORK, "urls.json"); outf = os.path.join(WORK, "checked.json")
    open(js, "w").write(CHECK_JS); json.dump(urls, open(inf, "w"))
    try:
        subprocess.run(["node", js, inf, outf], timeout=60 * 40, check=False)
    except subprocess.TimeoutExpired:
        print("링크 확인 시간 초과 — 확인된 것만 씀")
    return json.load(open(outf)) if os.path.exists(outf) else {}


def ok(R, r):
    v = R.get(r["url"])
    if v is None or v["st"] == "ERR": return None
    return not (v["hit"] or str(v["st"]) in ("404", "410"))


def choose(C, R, kind, closed):
    hos = dedupe(C[kind]["hos"]); off = dedupe(C[kind]["off"])
    pri = [r for r in hos if kind == "신규" and ("신규간호사" in r["name"] or "졸업예정" in r["emp"])]
    res = []
    plan = [(pri, 15), ([r for r in hos if r["end"] and r not in pri], None), ([r for r in hos if not r["end"] and r not in pri], 5), (off, 10)]
    for pool, want in plan:
        if want is None: want = 45 - len(res)
        n = 0
        for r in pool:
            if n >= want or len(res) >= 60: break
            s = ok(R, r)
            if s is False: closed.append(r); continue
            if s: res.append(r); n += 1
    for r in hos:                         # 모자라면 병원 공고로 채움
        if len(res) >= 60: break
        if r not in res and ok(R, r): res.append(r)
    res.sort(key=lambda r: r["end"] or "9999")
    return res


def urls_to_check(C):
    u = []
    for k in ("신규", "경력"):
        hos = dedupe(C[k]["hos"]); off = dedupe(C[k]["off"])
        pri = [r for r in hos if k == "신규" and ("신규간호사" in r["name"] or "졸업예정" in r["emp"])][:25]
        u += [r["url"] for r in pri + [r for r in hos if r["end"]][:75] + [r for r in hos if not r["end"]][:10] + off[:18]]
    return list(dict.fromkeys(u))


# ---------- 4. 기사 ----------
def when(r):
    if not r["end"]: return "채용시까지"
    d = datetime.date.fromisoformat(r["end"])
    return f"~{d.month}/{d.day}({WD[d.weekday()]})"


def table(rs):
    rows = "".join(
        f'\n\t\t<tr>\n\t\t\t<td>{when(r)}</td>\n\t\t\t<td><a href="{html.escape(r["url"])}" target="_blank" rel="noopener">{html.escape(r["name"], quote=False)}</a></td>'
        f'\n\t\t\t<td>{r["emp"]}</td>\n\t\t\t<td>{r["ctr"]}</td>\n\t\t</tr>' for r in rs)
    return ('<table>\n\t<thead>\n\t\t<tr>\n\t\t\t<th scope="col">모집기간</th>\n\t\t\t<th scope="col">병원명(클릭 시 해당공고로 이동)</th>'
            '\n\t\t\t<th scope="col">고용형태</th>\n\t\t\t<th scope="col">계약형태</th>\n\t\t</tr>\n\t</thead>\n\t<tbody>' + rows + '\n\t</tbody>\n</table>\n')


def save_img(src, aid, k, ym):
    im = Image.open(src)
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA"); bg = Image.new("RGB", im.size, "white"); bg.paste(im, mask=im.split()[-1]); im = bg
    im = im.convert("RGB")
    if im.width > 1200: im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
    os.makedirs(f"news/photo/{ym}", exist_ok=True)
    im.save(f"news/photo/{ym}/{aid}_{k}.jpg", quality=88, optimize=True, progressive=True)
    return round(im.height * 600 / im.width)


def fig(aid, k, ym, h, link=None, alt=""):
    img = f'<img loading="lazy" alt="{html.escape(alt)}" height="{h}" src="/news/photo/{ym}/{aid}_{k}.jpg" width="600" />'
    if link: img = f'<a href="{link}" target="_blank" rel="noopener">{img}</a>'
    return f"<figure>{img}\n<figcaption></figcaption>\n</figure>\n"


def pick_books():
    B = json.load(open(os.path.join(HERE, "books", "books.json"), encoding="utf-8"))
    used = set()
    lst = open("jobs.html", encoding="utf-8").read()
    m = re.search(r'<a href="news/(\d+)\.html">\s*(?:<img[^>]*>\s*)?<div><h2>\[채용공고\][^<]*주', lst)
    if m: used = set(re.findall(r"product_no=(\d+)", open(f"news/{m.group(1)}.html", encoding="utf-8").read()))
    fresh = [b for b in B if str(b["product_no"]) not in used]
    return (fresh + [b for b in B if b not in fresh])[:3]


def banner(path, label, kind):
    """배너가 있으면 그대로, 없으면 banners/ 에서 찾고, 그래도 없으면 지난주 배너로 임시 배너를 만든다."""
    if path and os.path.exists(path): return path
    bdir = os.path.join(HERE, "banners")
    mine = os.path.join(bdir, f"{label}-{kind}.jpg")
    if os.path.exists(mine): return mine
    wk = lambda f: tuple(map(int, re.findall(r"\d+", f)[:3]))   # (년, 월, 주) 순서로 가장 최근 배너
    olds = sorted((f for f in os.listdir(bdir) if re.fullmatch(rf"\d+년 \d+월 \d+주-{kind}\.jpg", f)), key=wk)
    if not olds: sys.exit(f"{kind} 배너가 하나도 없음")
    try: import cv2  # noqa
    except ImportError: subprocess.run([sys.executable, "-m", "pip", "install", "-q", "opencv-python-headless"], check=True)
    sys.path.insert(0, HERE); import make_banner
    out = os.path.join(bdir, f"{label}-{kind}-임시.jpg")
    make_banner.make(os.path.join(bdir, olds[-1]), label, f"{kind}간호사 채용공고", out)
    print(f"※ {kind} 배너가 없어 임시 배너를 만들었음: {out}")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--label", required=True, help='예: "2026년 12월 4주"')
    ap.add_argument("--new-banner"); ap.add_argument("--career-banner")
    ap.add_argument("--dry", action="store_true", help="기사는 만들지 않고 표만 확인")
    a = ap.parse_args()
    a.new_banner = banner(a.new_banner, a.label, "신규")
    a.career_banner = banner(a.career_banner, a.label, "경력")
    today = datetime.datetime.now(KST).date()
    print("널스링크 공고 읽는 중…")
    C = candidates(fetch_open(), today)
    urls = urls_to_check(C)
    print(f"최종 링크 {len(urls)}곳 마감 확인 중… (20~40분)")
    R = check(urls)
    closed = []
    new, car = choose(C, R, "신규", closed), choose(C, R, "경력", closed)
    for k, rs in (("신규", new), ("경력", car)):
        print(f"{k} {len(rs)}건 (탈임상 {sum(1 for r in rs if r['name'].endswith('(보건관리자)'))}, 채용시까지 {sum(1 for r in rs if not r['end'])})")
        if len(rs) < 30: print(f"  ※ {k} 30건 미만")
    print(f"마감이라 뺀 공고 {len(closed)}건")
    json.dump({"신규": new, "경력": car, "closed": closed}, open(os.path.join(WORK, "result.json"), "w"), ensure_ascii=False, indent=1)
    if a.dry: return
    nums = [int(f[:-5]) for f in os.listdir("news") if re.fullmatch(r"\d+\.html", f)]
    aid = max(nums + [21706]) + 1
    ym = datetime.datetime.now(KST).strftime("%Y%m")
    books = pick_books()
    BOOK = "https://fornursebook.com/product/detail.html?product_no={}&amp;cate_no=123&amp;display_group=1"
    h = [save_img(a.new_banner, aid, 1, ym)] + [save_img(os.path.join(HERE, "books", books[0]["file"]), aid, 2, ym),
         save_img(a.career_banner, aid, 3, ym), save_img(os.path.join(HERE, "books", books[1]["file"]), aid, 4, ym),
         save_img(os.path.join(HERE, "books", books[2]["file"]), aid, 5, ym)]
    body = (fig(aid, 1, ym, h[0], alt=f"{a.label} 신규간호사 채용공고") + fig(aid, 2, ym, h[1], BOOK.format(books[0]["product_no"]), books[0]["title"]) + table(new)
            + fig(aid, 3, ym, h[2], alt=f"{a.label} 경력간호사 채용공고") + fig(aid, 4, ym, h[3], BOOK.format(books[1]["product_no"]), books[1]["title"]) + table(car)
            + fig(aid, 5, ym, h[4], BOOK.format(books[2]["product_no"]), books[2]["title"]))
    spec = {"board": "jobs", "sub": "채용공고", "reporter": "이도해 기자", "id": aid,
            "title": f"[채용공고] {a.label} 신규, 경력간호사 채용", "subs": [], "body_html": body}
    sp = os.path.join(WORK, "spec.json"); json.dump(spec, open(sp, "w"), ensure_ascii=False)
    subprocess.run([sys.executable, ".github/scripts/new_article.py", sp], check=True)
    subprocess.run([sys.executable, ".github/scripts/jobcal.py", str(aid)], check=True)
    print(f"완료: news/{aid}.html  도서 배너: {', '.join(b['title'] for b in books)}")


if __name__ == "__main__":
    main()
