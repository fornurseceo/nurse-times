# 첫 화면 시계 둘레 카드 6장 = 게시판별 가장 최근 기사 (깃허브가 1시간마다 자동 실행: .github/workflows/intro-cards.yml)
#  실제 사이트(fornurse.co.kr) 게시판 목록을 읽어 data/intro-cards.json 에 저장 → js/main.js 가 읽어 카드 사진·제목·링크를 바꿈
#  카드 내용이 그대로면 파일을 건드리지 않음(쓸데없는 커밋 없음)
# 직접 실행: pip install playwright && python -m playwright install chromium && python .github/scripts/intro_cards.py
import json, re, sys, urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]          # 저장소 맨 위 (= 사이트 폴더)
OUT = ROOT / "data/intro-cards.json"
RING = [("S1N11", "병원뉴스"), ("S1N12", "대학뉴스"), ("S1N4", "널스탐방"),
        ("S1N9", "널스채용"), ("S1N5", "널싱튜브"), ("S1N15", "이널싱")]
LOCAL_ARTICLE = {"21694": "article.html"}
LIVE = "https://www.fornurse.co.kr/news/articleView.html?idxno="
GRAB = r"""() => [...document.querySelectorAll('.altlist-webzine-item')].map(l => {
  const a = l.querySelector('.altlist-subject a'), im = l.querySelector('img');
  const info = [...l.querySelectorAll('.altlist-info-item')].map(e => e.textContent.trim());
  return {t: a.textContent.trim().replace(/\s+/g, ' '), id: (a.href.match(/idxno=(\d+)/) || [])[1], img: im ? im.getAttribute('src') : '', when: info[info.length - 1] || ''};
})"""


def big(img):
    """목록 작은 사진(_v150) → 원본 사진 (있으면)"""
    url = img.replace("/thumbnail/", "/photo/").replace("_v150.", ".")
    try:
        urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Range": "bytes=0-0"}), timeout=15).close()
        return url
    except Exception:
        return img


cards = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page()
    for code, theme in RING:
        for k in range(3):        # 실제 사이트가 가끔 느려서 3번까지 다시 시도
            try:
                pg.goto(f"https://www.fornurse.co.kr/news/articleList.html?sc_section_code={code}&view_type=sm", wait_until="domcontentloaded", timeout=60000)
                pg.wait_for_selector(".altlist-webzine-item", timeout=30000)
                break
            except Exception as e:
                print("다시 시도", theme, k + 1, str(e)[:80])
                if k == 2:
                    raise
                pg.wait_for_timeout(5000)
        it = next(x for x in pg.evaluate(GRAB) if x["id"] and x["img"])      # 사진 있는 가장 최근 글
        i = it["id"]
        date = re.sub(r"^\d{4}-", "", it["when"].split(" ")[0]).replace("-", ".")
        article = LOCAL_ARTICLE.get(i) or (f"news/{i}.html" if (ROOT / f"news/{i}.html").exists() else LIVE + i)
        cards.append({"theme": theme, "id": i, "date": date, "title": re.sub(r"^\[(채용공고|간호논문)\]\s*", "", it["t"]),
                      "img": big(it["img"]), "article": article})
        print(theme, i, date, it["t"][:30])
    b.close()

old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
if old.get("cards") == cards:
    print("바뀐 기사 없음")
    sys.exit(0)
OUT.parent.mkdir(exist_ok=True)
now = datetime.now(timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M")
OUT.write_text(json.dumps({"updated": now, "cards": cards}, ensure_ascii=False, indent=1), encoding="utf-8")
print("저장:", OUT)
