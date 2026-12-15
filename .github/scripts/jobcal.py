"""첫 화면 널스채용 달력을 주간 채용공고 기사 표로 다시 만든다.

사용: python .github/scripts/jobcal.py 21724      (기사 번호)
      python .github/scripts/jobcal.py             (널스채용 게시판에서 가장 최근 '[채용공고] …주 …채용' 기사)

기사 안 표(모집기간 · 병원명 · 고용형태 · 계약형태)를 모두 읽어
- 마감일별로 달력 칸과 그날 마감 목록을 만들고
- '채용시까지' 공고는 맨 아래 '채용 시까지' 묶음에 넣는다.
index.html 의 <!-- JOBCAL START --> ~ <!-- JOBCAL END --> 사이만 바꾼다.
"""
import datetime, html, os, re, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
os.chdir(ROOT)
KST = datetime.timezone(datetime.timedelta(hours=9))
WD = "월화수목금토일"
attr = lambda t: html.escape(t, quote=True)


def latest_jobs_article():
    lst = open("jobs.html", encoding="utf-8").read()
    for aid, title in re.findall(r'<li (?:data-off )?data-sub="[^"]*"[^>]*><a href="news/(\d+)\.html">.*?<h2>(.*?)</h2>', lst, re.S):
        if re.search(r"\[채용공고\].*\d+주", html.unescape(title)):
            return aid
    sys.exit("주간 채용공고 기사를 찾지 못함")


def rows_of(aid, today):
    s = open(f"news/{aid}.html", encoding="utf-8").read()
    title = html.unescape(re.search(r'<h1 class="art-title">(.*?)</h1>', s, re.S).group(1)).replace("[채용공고]", "").strip()
    out = []
    for tr in re.findall(r"<tr>(.*?)</tr>", s, re.S):
        td = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
        if len(td) < 4: continue
        when = re.sub(r"<[^>]+>", "", td[0]).strip()
        a = re.search(r'<a href="([^"]+)"', td[1])
        name = html.unescape(re.sub(r"<[^>]+>", "", td[1])).strip()
        emp = html.unescape(re.sub(r"<[^>]+>", "", td[2])).strip()
        ctr = html.unescape(re.sub(r"<[^>]+>", "", td[3])).strip()
        m = re.search(r"(\d{1,2})/(\d{1,2})", when)
        day = None
        if m:
            mo, d = int(m.group(1)), int(m.group(2))
            y = today.year + (1 if mo < today.month - 6 else 0) - (1 if mo > today.month + 6 else 0)
            day = datetime.date(y, mo, d)
        out.append(dict(day=day, url=html.unescape(a.group(1)) if a else "", name=name, emp=emp, ctr=ctr))
    return title, out


def short(name):
    return re.sub(r"\s*\(.*$", "", name).strip() or name


def item(r):
    href = f'<a href="{attr(r["url"])}" target="_blank" rel="noopener">' if r["url"] else "<a>"
    return f'<li>{href}<b>{html.escape(r["name"], quote=False)}</b><small>{html.escape(r["emp"], quote=False)} · {html.escape(r["ctr"], quote=False)}</small></a></li>'


def build(aid, title, rows, today):
    MAX = 6   # 날짜별 목록은 6건까지만, 나머지는 기사로
    more = lambda n: (f'<a class="cal-go" href="news/{aid}.html">공고 더 보러가기 <span>(+{n - MAX}곳)</span></a>' if n > MAX else "")
    days = {}
    for r in rows:
        if r["day"]: days.setdefault(r["day"], []).append(r)
    always = [r for r in rows if not r["day"]]
    start = today - datetime.timedelta(days=today.weekday())
    last = max(list(days) + [start + datetime.timedelta(days=34)])
    end = last + datetime.timedelta(days=6 - last.weekday())
    cells, lists = [], []
    d = start
    while d <= end:
        cls = "cal-day" + (" is-sat" if d.weekday() == 5 else " is-sun" if d.weekday() == 6 else "")
        if d < today: cls += " is-past"
        elif d == today: cls += " is-today"
        num = f"{d.month}월 {d.day}" if (d == start or d.day == 1) else str(d.day)
        lab = f"{d.month}월 {d.day}일 {WD[d.weekday()]}요일"
        rs = days.get(d)
        if rs:
            names = list(dict.fromkeys(short(r["name"]) for r in rs))
            li = "".join(f"<li>{html.escape(n, quote=False)}</li>" for n in names[:2])
            if len(rs) > 2: li += f'<li class="cal-more">외 {len(rs) - 2}곳</li>'
            cells.append(f'<button type="button" class="{cls}" data-day="{d}" data-date="{d}" aria-label="{lab}, 마감 {len(rs)}곳" aria-pressed="false">'
                         f'<span class="cal-num">{num}</span><span class="cal-n">{len(rs)}</span><ul class="cal-names">{li}</ul></button>')
            lists.append(f'<div class="cal-list" data-day="{d}" hidden><p class="cal-list-head"><b>{d.month}월 {d.day}일({WD[d.weekday()]})</b> 마감 <span>{len(rs)}곳</span></p>'
                         f'<ul>{"".join(item(r) for r in rs[:MAX])}</ul>{more(len(rs))}</div>')
        else:
            cells.append(f'<div class="{cls}" data-date="{d}" aria-label="{lab}, 마감 공고 없음"><span class="cal-num">{num}</span></div>')
        d += datetime.timedelta(days=1)
    alw = (f'\n            <details class="cal-always"><summary>채용 시까지 <span>{len(always)}곳</span></summary><ul>{"".join(item(r) for r in always[:MAX])}</ul>{more(len(always))}</details>'
           if always else "")
    return f'''<!-- JOBCAL START (.github/scripts/jobcal.py 가 채움 — 직접 고치지 말고 스크립트를 다시 실행) -->
    <section class="jobcal" aria-labelledby="jobTitle">
      <div class="wrap">
        <div class="sec-row">
          <h2 class="sec-title" id="jobTitle"><a href="jobs.html">널스채용</a></h2>
          <a class="jobcal-all" href="news/{aid}.html">{html.escape(title, quote=False)} 전체 보기</a>
        </div>
        <div class="jobcal-grid">
          <div class="cal" data-cal>
            <p class="cal-month"><b>{start.year}년 {start.month}월</b> 채용 마감 일정</p>
            <div class="cal-head" aria-hidden="true">{"".join(f"<span>{w}</span>" for w in WD)}</div>
            <div class="cal-body">
              {"".join(cells)}
            </div>
          </div>
          <div class="cal-side" aria-live="polite">
            <p class="cal-hint">날짜를 누르면 그날 마감하는 공고가 보여요. 병원 이름을 누르면 공고 페이지로 이동해요.</p>
            {"".join(lists)}{alw}
          </div>
        </div>
      </div>
    </section>
<!-- JOBCAL END -->'''


def update_banner(aid, title):
    """많이 본 기사 아래 '널스채용' 바로가기 배너(첫 화면·게시판·기사 페이지)를 이 기사로"""
    m = re.search(r"(\d{4}년 \d{1,2}월 \d주)", title)
    if not m: return 0
    n = 0
    files = [f for f in os.listdir(".") if f.endswith(".html")] + ["news/" + f for f in os.listdir("news") if f.endswith(".html")]
    for f in files:
        s = open(f, encoding="utf-8").read()
        if 'class="job-banner"' not in s: continue
        pre = "../" if f.startswith("news/") else ""
        t = re.sub(r'(<a class="job-banner" href=")[^"]*(">\s*<span class="job-label">널스채용</span>\s*<strong>)[^<]*(<br>)',
                   lambda x: f"{x.group(1)}{pre}news/{aid}.html{x.group(2)}{m.group(1)}{x.group(3)}", s)
        if t != s:
            open(f, "w", encoding="utf-8").write(t); n += 1
    return n


def main():
    aid = sys.argv[1] if len(sys.argv) > 1 else latest_jobs_article()
    today = datetime.datetime.now(KST).date()
    title, rows = rows_of(aid, today)
    if not rows: sys.exit(f"{aid} 기사에서 표를 찾지 못함")
    ix = open("index.html", encoding="utf-8").read()
    a = ix.index("<!-- JOBCAL START"); b = ix.index("<!-- JOBCAL END -->") + len("<!-- JOBCAL END -->")
    ix = ix[:a] + build(aid, title, rows, today) + ix[b:]
    open("index.html", "w", encoding="utf-8").write(ix)
    print(f"달력: {aid} {title} — 공고 {len(rows)}건")
    print(f"널스채용 바로가기 배너: {update_banner(aid, title)}개 페이지")


if __name__ == "__main__":
    main()
