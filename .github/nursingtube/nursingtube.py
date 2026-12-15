"""널싱튜브 하루 한 편 자동 등록 (매일 0시, .github/workflows/nursingtube.yml)

규칙 (대표 지정)
- channels.json 의 채널(간호사유튜브 리스트업 시트)에서 최근 3개월 안에 올라온 '영상'만 (쇼츠·라이브 제외)
- 간호사타임즈에 이미 올라간 영상은 다시 안 올림
- 하루에 한 편. 올릴 영상이 없으면 그날은 안 올림
- 본문: 유튜브 퍼가기(iframe) + 가운데 정렬 문구 + [채널명](채널 링크) + 간호사타임즈 로고

사용: python3 .github/nursingtube/nursingtube.py [--dry]
"""
import datetime, glob, html, json, os, re, subprocess, sys, tempfile, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
os.chdir(ROOT)
KST = datetime.timezone(datetime.timedelta(hours=9))
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      "Accept-Language": "ko-KR,ko;q=0.9"}
DAYS = {"초": 0, "분": 0, "시간": 0, "일": 1, "주": 7, "개월": 30, "년": 365}
LIMIT_DAYS = 92          # 최근 3개월
esc = lambda t: html.escape(t, quote=False)
attr = lambda t: html.escape(t, quote=True)


def get(url, tries=3):
    for i in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30).read()
        except Exception as e:
            err = e; time.sleep(3 * (i + 1))
    raise err


def age_days(t):
    """'3주 전', '1개월 전', '스트리밍 시간: 2일 전' → 대략 며칠 전인지. 모르면 None"""
    m = re.search(r"(\d+)\s*(초|분|시간|일|주|개월|년)\s*전", t or "")
    return int(m.group(1)) * DAYS[m.group(2)] if m else None


def videos(ch):
    """채널 '동영상' 탭(쇼츠·라이브는 다른 탭이라 안 나옴)의 최근 영상들"""
    for i in range(3):
        h = get(f"https://www.youtube.com/channel/{ch['channel_id']}/videos").decode("utf-8", "ignore")
        m = re.search(r"var ytInitialData = (\{.*?\});</script>", h, re.S)
        if m: break
        time.sleep(5)
    else:
        raise RuntimeError("채널 화면을 못 읽음")
    d = json.loads(m.group(1))
    out = []

    def walk(o):
        if isinstance(o, dict):
            if "lockupViewModel" in o:
                v = o["lockupViewModel"]
                if v.get("contentType") == "LOCKUP_CONTENT_TYPE_VIDEO":
                    s = json.dumps(v, ensure_ascii=False)
                    texts = re.findall(r'"content": "((?:[^"\\]|\\.)*)"', s)
                    title = json.loads(f'"{texts[0]}"') if texts else ""
                    when = next((t for t in texts if age_days(t) is not None), "")
                    if "예정" not in when:
                        out.append(dict(id=v["contentId"], title=title, when=when, age=age_days(when), ch=ch))
                return
            if "videoRenderer" in o:      # 예전 화면 구조
                v = o["videoRenderer"]; when = v.get("publishedTimeText", {}).get("simpleText", "")
                out.append(dict(id=v["videoId"], title="".join(r["text"] for r in v["title"]["runs"]), when=when, age=age_days(when), ch=ch))
                return
            for x in o.values(): walk(x)
        elif isinstance(o, list):
            for x in o: walk(x)
    walk(d)
    return out


def is_short(vid):
    """쇼츠 주소가 그대로 열리면(200) 쇼츠, 일반 영상이면 watch 로 넘어감(303)"""
    try:
        req = urllib.request.Request(f"https://www.youtube.com/shorts/{vid}", headers=UA, method="HEAD")
        class NoRedir(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k): return None
        r = urllib.request.build_opener(NoRedir).open(req, timeout=20)
        return r.status == 200
    except urllib.error.HTTPError as e:
        return False
    except Exception:
        return False


def posted_ids():
    ids = set()
    for f in glob.glob("news/*.html"):
        s = open(f, encoding="utf-8").read()
        ids.update(re.findall(r"(?:youtube(?:-nocookie)?\.com/embed/|youtu\.be/|watch\?v=|/shorts/)([\w-]{11})", s))
    return ids


def recent_labels(n=3):
    lst = open("tube.html", encoding="utf-8").read()
    return re.findall(r'<small class="item-label">(.*?)</small>', lst)[:n]


def clean_title(t):
    t = re.sub(r"\s*#\S+", "", t)                       # 해시태그
    t = re.sub(r"[\U0001F000-\U0001FAFF☀-➿️‍]", "", t)   # 이모지
    return re.sub(r"\s+", " ", t).strip(" |-")


def main():
    dry = "--dry" in sys.argv
    chans = [c for c in json.load(open(os.path.join(HERE, "channels.json"), encoding="utf-8")) if c.get("channel_id")]
    have = posted_ids()
    cands = []
    for c in chans:
        try:
            vs = videos(c)
        except Exception as e:
            print("채널 못 읽음:", c["name"], e); continue
        for v in vs:
            if v["age"] is None or v["age"] > LIMIT_DAYS or v["id"] in have: continue
            cands.append(v)
        time.sleep(1)
    cands.sort(key=lambda v: v["age"])
    print(f"후보 {len(cands)}편")
    recent = recent_labels()
    pick = None
    for pool in ([v for v in cands if v["ch"]["label"] not in recent], cands):   # 최근 3일 채널은 되도록 피함
        for v in pool:
            if is_short(v["id"]):
                print("쇼츠라 뺌:", v["id"], v["title"]); continue
            pick = v; break
        if pick: break
    if not pick:
        print("오늘 올릴 영상 없음"); return
    ch, vid = pick["ch"], pick["id"]
    title = clean_title(pick["title"])
    print("올릴 영상:", ch["label"], vid, title, pick["when"])
    if dry: return

    nums = [int(f[5:-5]) for f in glob.glob("news/*.html") if re.fullmatch(r"news/\d+\.html", f)]
    aid = max(nums + [21706]) + 1
    ym = datetime.datetime.now(KST).strftime("%Y%m")
    os.makedirs(f"news/photo/{ym}", exist_ok=True)
    img = None
    for q in ("maxresdefault", "sddefault", "hqdefault"):
        try:
            img = get(f"https://i.ytimg.com/vi/{vid}/{q}.jpg", 1); break
        except Exception:
            pass
    cover = None
    if img:
        from PIL import Image
        import io
        im = Image.open(io.BytesIO(img)).convert("RGB")
        if im.width > 1280: im = im.resize((1280, round(im.height * 1280 / im.width)))
        cover = f"/news/photo/{ym}/{aid}_1.jpg"
        im.save("." + cover, quality=85, optimize=True, progressive=True)

    C = ' style="text-align:center"'
    body = (f'<div><iframe loading="lazy" title="{attr(title)}" src="https://www.youtube.com/embed/{vid}" '
            f'width="560" height="315" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" '
            f'referrerpolicy="strict-origin-when-cross-origin" allowfullscreen=""></iframe></div>\n'
            f'<p{C}>하단 문구를 클릭하시면</p>\n<p{C}>해당 채널로 이동합니다♥</p>\n'
            f'<p{C}><a href="{attr(ch["url"])}" target="_blank" rel="noopener">[{esc(ch["label"])}]</a></p>\n'
            f'<figure><img loading="lazy" alt="간호사타임즈" height="150" src="/assets/img/nursingtube-logo.png" width="420" />\n<figcaption></figcaption>\n</figure>')
    spec = {"board": "tube", "sub": "", "reporter": "이도해 기자", "id": aid,
            "title": f"[{ch['label']}] {title}", "label": ch["label"], "list_title": title,
            "body_html": body}
    if cover: spec["cover_photo"] = cover
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        json.dump(spec, f, ensure_ascii=False)
    subprocess.run([sys.executable, ".github/scripts/new_article.py", f.name], check=True)
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        open(out, "a").write(f"msg=널싱튜브: [{ch['label']}] {title}\n")


if __name__ == "__main__":
    main()
