"""기사 본문이 바뀐 기사에 '수정 시각'을 붙인다.

push 될 때 바뀐 news/숫자.html 파일만 보고,
제목·부제·본문 글자가 실제로 달라졌을 때만 바이라인의 '입력' 옆에
<span class="upd">수정 YYYY.MM.DD HH:MM</span> 을 넣거나 새 시각으로 바꾼다.
(사진 주소·디자인 버전처럼 글자가 안 바뀐 변경은 수정으로 치지 않음)
사용: python mark_modified.py <이전 커밋> <새 커밋>
"""
import datetime, html, re, subprocess, sys

before, after = sys.argv[1], sys.argv[2]
KST = datetime.timezone(datetime.timedelta(hours=9))
now = datetime.datetime.now(KST).strftime("%Y.%m.%d %H:%M")


def git(*a):
    return subprocess.run(["git", *a], capture_output=True, text=True).stdout


def text_of(doc):
    """제목·부제·본문 글자만 뽑아 비교용으로 정리"""
    parts = []
    for pat in (r'<h1 class="art-title">(.*?)</h1>',
                r'<ul class="art-sub">(.*?)</ul>',
                r'id="artBody">(.*?)(?:<section|<nav class="art-nav"|</article>)'):
        m = re.search(pat, doc, re.S)
        parts.append(m.group(1) if m else "")
    t = re.sub(r"<[^>]+>", " ", "\n".join(parts))
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


if not before or set(before) == {"0"}:
    sys.exit(0)

# 부분 복제(blob:none)에서 필요한 옛 파일 내용을 한 번에 받아 두기 (파일마다 따로 받으면 매우 느림)
git("diff", "--stat", before, after, "--", "news/")

changed = []
for line in git("diff", "--name-status", before, after, "--", "news/").splitlines():
    st, *paths = line.split("\t")
    path = paths[-1]
    if st != "M" or not re.fullmatch(r"news/\d+\.html", path):
        continue  # 새로 올린 기사(A)는 입력 시각만
    old, new = git("show", f"{before}:{path}"), git("show", f"{after}:{path}")
    if not old or text_of(old) == text_of(new):
        continue
    upd = f'<span class="upd">수정 {now}</span>'
    if '<span class="upd">' in new:
        doc = re.sub(r'<span class="upd">[^<]*</span>', upd, new, count=1)
    else:
        doc = re.sub(r'(<p class="byline">.*?<span>입력 [^<]*</span>)', r"\1" + upd, new, count=1, flags=re.S)
    if doc != new:
        open(path, "w", encoding="utf-8").write(doc)
        changed.append(path)

print("수정 시각 붙인 기사:", ", ".join(changed) or "없음")
