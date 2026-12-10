"""'많이 본 기사' 10개를 모든 페이지에서 새로 채운다.

  1번      가장 최근 널스탐방
  2~9번    가장 최근 병원뉴스 8개 (최신순)
  10번     가장 최근 널싱튜브
미공개(data-off) 기사는 빼고 고름. 기사 등록·수정·미공개·삭제 뒤에 자동으로 돌아감
(admin_jobs.py, new_article.py). 손으로 돌릴 때: python .github/scripts/best_list.py
"""
import glob, os, re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def latest(board, n):
    s = open(os.path.join(ROOT, f"{board}.html"), encoding="utf-8").read()
    out = []
    for aid, title in re.findall(r'<li data-sub="[^"]*"(?: class="no-thumb")?><a href="news/(\d+)\.html">.*?<h2>(.*?)</h2>', s, re.S):
        if os.path.exists(os.path.join(ROOT, "news", f"{aid}.html")):
            out.append((aid, title.strip()))
        if len(out) >= n: break
    return out


def picks():
    return latest("visit", 1) + latest("hospital", 8) + latest("tube", 1)


def update():
    items = picks()
    pat = re.compile(r'(<ol class="best-list">\n)(.*?)(\n[ \t]*</ol>)', re.S)
    changed = 0
    for f in glob.glob(os.path.join(ROOT, "*.html")) + glob.glob(os.path.join(ROOT, "news", "*.html")):
        s = open(f, encoding="utf-8").read()
        m = pat.search(s)
        if not m: continue
        ind = re.match(r"[ \t]*", m.group(2)).group(0) or "          "
        pre = "../" if os.path.basename(os.path.dirname(f)) == "news" else ""
        me = os.path.basename(f)[:-5] if pre else None
        lis = "\n".join(
            f'{ind}<li><a href="{pre}news/{aid}.html"{" aria-current=\"page\"" if aid == me else ""}>{t}</a></li>'
            for aid, t in items)
        if lis != m.group(2):
            s = s[:m.start(2)] + lis + s[m.end(2):]
            open(f, "w", encoding="utf-8").write(s); changed += 1
    return changed


if __name__ == "__main__":
    print("많이 본 기사:", [a for a, _ in picks()], "바뀐 페이지", update())
