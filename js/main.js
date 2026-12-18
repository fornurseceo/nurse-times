// 간호사타임즈 시안 — 메뉴 열기(휴대폰), 메뉴가 위에 붙으면 작은 제호 보이기, 맨 위로 버튼
(function () {
  var gnb = document.querySelector('.gnb');
  var toggle = document.querySelector('.gnb-toggle');
  var toTop = document.querySelector('.to-top');

  if (toggle) {
    toggle.addEventListener('click', function () {
      var open = gnb.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  function onScroll() {
    var y = window.scrollY;
    gnb.classList.toggle('is-stuck', gnb.getBoundingClientRect().top <= 0 && y > 0);
    toTop.classList.toggle('is-on', y > 600);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
})();

// 기사 본문: 읽은 만큼 주황 줄, 글자 크기, 주소 복사
(function () {
  var body = document.getElementById('artBody');
  if (!body) return;
  var bar = document.querySelector('.read-bar span');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function progress() {
    var r = body.getBoundingClientRect();
    var p = Math.min(Math.max((window.innerHeight - r.top) / (r.height + window.innerHeight * .4), 0), 1);
    bar.style.transform = 'scaleX(' + p + ')';
  }
  if (!reduce) { window.addEventListener('scroll', progress, { passive: true }); progress(); }

  var size = 18;
  document.querySelectorAll('[data-font]').forEach(function (b) {
    b.addEventListener('click', function () {
      size = Math.min(22, Math.max(15, size + (b.dataset.font === 'up' ? 1 : -1)));
      body.style.setProperty('--fs', size + 'px');
    });
  });

  var copy = document.querySelector('[data-copy]');
  if (copy) copy.addEventListener('click', function () {
    var done = function () { copy.classList.add('is-done'); setTimeout(function () { copy.classList.remove('is-done'); }, 1800); };
    if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(done, done); else done();
  });
})();

// 첫 화면 (메인만)
//  1) 둘레 카드가 차례로 켜지며 오른쪽에 그 테마의 최신 제목을 보여줌 (마우스를 올리면 그 카드)
//  1-1) 주사기 바늘이 켜진 카드(마우스 올린 카드)를 가리킴
//  2) 스크롤하면: 주사기와 카드 6장이 시계방향으로 딱 한 바퀴 → 카드·글자가 사라지고 시계틀이 커지며 화면을 덮음(시계 안 색이 다음 화면) → NURSES TIMES + 간호사타임즈 로고
(function () {
  var intro = document.getElementById('intro');
  if (!intro) return;
  var stage = intro.querySelector('.intro-stage');
  var cards = [].slice.call(intro.querySelectorAll('.ring-card'));
  var themes = [].slice.call(intro.querySelectorAll('.intro-themes li'));
  var head = intro.querySelector('.intro-headline');
  var brand = intro.querySelector('.intro-brand'), mark = intro.querySelector('.brand-mark'), boards = intro.querySelector('.brand-boards');
  var fades = [].slice.call(intro.querySelectorAll('.ring-card, .intro-now, .intro-scroll, .intro-tagline, .intro-head'));
  var clock = intro.querySelector('.intro-clock'), fill = intro.querySelector('.clock-fill');
  var inner = [].slice.call(intro.querySelectorAll('.clock-hand, .clock-pin, .clock-rn, .clock-name, .clock-year'));
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var on = 0, timer = null, progress = 0;
  // 분침(주사기 그림은 바늘이 위 = -90°)이 카드 쪽을 가리키도록 돌릴 각도. 가까운 방향으로 돎
  var ring = intro.querySelector('.intro-ring'), aim = null;
  function point(card) {
    // 화면 위치를 재면 스크롤로 돈 만큼(--spin)이 두 번 더해져 어긋남 → 카드의 둘레 각도(--a)로 바로 계산
    var deg = parseFloat(card.style.getPropertyValue('--a')) + 90;
    if (aim === null) aim = deg; else aim += ((deg - aim) % 360 + 540) % 360 - 180;
    ring.style.setProperty('--aim', aim + 'deg');
  }
  function show(i) {
    on = i;
    point(cards[i]);
    cards.forEach(function (c, k) { c.classList.toggle('is-on', k === i); });
    themes.forEach(function (t, k) { t.classList.toggle('is-on', k === i); });
    var c = cards[i];
    head.href = c.dataset.article || c.href;   // 오른쪽 제목은 기사로, 카드는 게시판으로
    head.innerHTML = '<small>' + c.dataset.theme + ' · ' + c.dataset.date + '</small><b>' + c.dataset.title + '</b>';
  }
  function cycle() { if (progress < 0.01) show((on + 1) % cards.length); }
  function start() { stop(); if (!reduce) timer = setInterval(cycle, 2800); }
  function stop() { if (timer) clearInterval(timer); timer = null; }
  cards.forEach(function (c, k) {
    c.addEventListener('mouseenter', function () { stop(); show(k); });
    c.addEventListener('focus', function () { stop(); show(k); });
    c.addEventListener('mouseleave', start);
  });
  show(0); start();
  // 카드 = 게시판별 최신 기사: 깃허브가 1시간마다 data/intro-cards.json 을 새로 만듦(.github/workflows/intro-cards.yml)
  //  파일이 있으면 사진·제목·날짜·기사 링크를 그걸로 바꿈. 못 읽으면 html 에 적힌 카드 그대로
  if (window.fetch) fetch('data/intro-cards.json?t=' + Math.floor(Date.now() / 6e5), { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (!d || !d.cards) return;
      d.cards.forEach(function (n) {
        var c = cards.filter(function (x) { return x.dataset.theme === n.theme; })[0];
        if (!c) return;
        var img = c.querySelector('img');
        if (n.img && img.getAttribute('src') !== n.img) { img.src = n.img; img.alt = n.theme + ' 최신 기사: ' + n.title; }
        c.dataset.article = n.article; c.dataset.date = n.date; c.dataset.title = n.title;
      });
      show(on);
    }).catch(function () {});
  if (reduce) return;

  var clamp = function (v) { return Math.min(Math.max(v, 0), 1); };
  var seg = function (p, a, b) { return clamp((p - a) / (b - a)); };
  var ease = function (t) { return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  var lerp = function (a, b, t) { return a + (b - a) * t; };

  function render() {
    var r = intro.getBoundingClientRect();
    var W = stage.clientWidth, H = stage.clientHeight;
    progress = clamp(-r.top / (r.height - H));
    // 휴대폰(세로 화면): 주사기 한 바퀴를 짧게 — 스크롤 .2 만에 한 바퀴, 나머지(시계 확대~글자)는 원래 비율 그대로
    var p = H > W ? (progress < .2 ? progress * (.30 / .2) : .30 + (progress - .2) * (.70 / .8)) : progress;

    // 구간: .02~.30 주사기 한 바퀴 / .30~.40 카드·글자 사라짐 / .36~.48 바늘·시계 글자 사라짐
    //       .38~.74 시계틀이 화면 가운데로 오며 커짐(안쪽이 다음 화면 색으로 차오름) / .76~.90 NURSES TIMES
    var spin = ease(seg(p, .02, .30));
    ring.style.setProperty('--spin', (360 * spin) + 'deg');
    var fade = 1 - seg(p, .30, .40);
    fades.forEach(function (el) { el.style.opacity = fade; el.style.pointerEvents = fade < .5 ? 'none' : ''; });
    var gone = 1 - seg(p, .36, .48);
    inner.forEach(function (el) { el.style.opacity = gone; });

    // 시계틀 확대: 시계 안쪽 원(지름의 95%)이 화면 대각선을 덮을 만큼 키움
    var z = ease(seg(p, .38, .74));
    var D = clock.offsetWidth || 1;
    var big = Math.hypot(W, H) / (D * .95) * 1.08;
    var sc = lerp(1, big, z * z);              // 처음엔 천천히, 나중에 빠르게 커짐
    var dx = (W / 2 - clock.offsetLeft) * z, dy = (H / 2 - clock.offsetTop) * z;   // offsetLeft/Top = 시계 가운데 → 화면 가운데로
    clock.style.transform = 'translate(-50%, -50%) translate(' + dx + 'px,' + dy + 'px) scale(' + sc + ')';
    fill.style.opacity = seg(p, .40, .62);
    var done = z >= 1;
    stage.style.background = done ? 'var(--nt-end)' : '';
    clock.style.visibility = done ? 'hidden' : '';
    var c = ease(seg(p, .76, .90));

    brand.style.opacity = c;
    brand.style.pointerEvents = c > .9 ? 'auto' : 'none';
    mark.style.transform = 'translateY(' + lerp(24, 0, c) + 'px)';
    boards.style.setProperty('--show', p > .86 ? 1 : 0);   // 아이콘은 글자가 다 나온 뒤 하나씩 떠오름
  }
  var ticking = false;
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(function () { ticking = false; render(); }); } }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  render();
})();

// 게시판: 작은 게시판 탭(전체·국내 간호사 …)으로 거르고, 20건씩 쪽 번호로 나눔
//  주소 ?sub=국내 간호사&page=2 를 읽고 씀 (새로고침·뒤로 가기에도 그 쪽 그대로)
(function () {
  var list = document.getElementById('boardList');
  if (!list) return;
  var tabs = [].slice.call(document.querySelectorAll('.board-tabs button'));
  var pager = document.querySelector('[data-pager]');
  // 한 페이지 기사 수: PC 는 data-pager(20), 휴대폰(760px 이하)은 data-pager-mobile(없으면 10)
  var mq = window.matchMedia('(max-width: 760px)');
  function perNow() { return !pager ? 1e9 : mq.matches ? +(pager.dataset.pagerMobile || 10) : +pager.dataset.pager; }
  var per = perNow();
  var items = [].slice.call(list.children).filter(function (li) { return !li.hasAttribute('data-off'); }), empty = document.querySelector('.board-empty');
  var sub = '', page = 1;
  function url() {
    var q = new URLSearchParams();
    if (sub) q.set('sub', sub);
    if (page > 1) q.set('page', page);
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
  }
  function link(n, label, cur, dis, aria) {
    var a = document.createElement('a');
    a.textContent = label; a.href = '#';
    if (aria) a.setAttribute('aria-label', aria);
    if (label === '‹' || label === '›') a.className = 'pager-arrow';
    if (cur) a.setAttribute('aria-current', 'page');
    if (dis) a.setAttribute('aria-disabled', 'true');
    else a.addEventListener('click', function (e) { e.preventDefault(); go(n, true); });
    return a;
  }
  function go(n, scroll) {
    var shown = items.filter(function (li) { return !sub || li.dataset.sub === sub; });
    var pages = Math.max(1, Math.ceil(shown.length / per));
    page = Math.min(Math.max(1, n), pages);
    items.forEach(function (li) { li.hidden = true; });
    shown.slice((page - 1) * per, page * per).forEach(function (li) { li.hidden = false; });
    if (empty) empty.hidden = shown.length > 0;
    tabs.forEach(function (t) { t.setAttribute('aria-selected', t.dataset.sub === sub ? 'true' : 'false'); });
    if (pager) {
      pager.innerHTML = '';
      pager.hidden = pages < 2;
      // 쪽 번호는 지금 쪽 둘레 10개까지
      var from = Math.max(1, Math.min(page - 4, pages - 9)), to = Math.min(pages, from + 9);
      pager.appendChild(link(page - 1, '‹', false, page === 1, '이전 페이지'));
      for (var k = from; k <= to; k++) pager.appendChild(link(k, String(k), k === page, false));
      pager.appendChild(link(page + 1, '›', false, page === pages, '다음 페이지'));
    }
    url();
    if (scroll) list.scrollIntoView({ block: 'start' });
  }
  tabs.forEach(function (t) { t.addEventListener('click', function () { sub = t.dataset.sub; go(1); }); });
  var q = new URLSearchParams(location.search);
  if (q.get('sub') && tabs.some(function (t) { return t.dataset.sub === q.get('sub'); })) sub = q.get('sub');
  go(+q.get('page') || 1);
  // 화면 폭이 바뀌면(휴대폰↔PC) 지금 보던 첫 기사가 들어 있는 쪽으로 다시 나눔
  var onMq = function () { var first = (page - 1) * per; per = perNow(); go(Math.floor(first / per) + 1); };
  if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);
})();

// 널스채용 캘린더: 날짜를 누르면 오른쪽(휴대폰은 아래)에 그날 마감 공고. 처음엔 오늘(없으면 가장 가까운 다음 날)
(function () {
  var cal = document.querySelector('[data-cal]');
  if (!cal) return;
  // 이번 주(월요일)가 첫 줄, 5주만 보임 (고객 요청: 12월 3주면 21일 월요일이 첫 줄)
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  var now = new Date(), mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  var from = ymd(mon), to = ymd(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 35)), td = ymd(now);
  var all = [].slice.call(cal.querySelectorAll('.cal-day[data-date]'));
  var keep = all.filter(function (c) { return c.dataset.date >= from && c.dataset.date < to; });
  if (keep.length < 7) keep = all.slice(-35);        // 달력 자료가 오래됐으면 마지막 5주
  all.forEach(function (c) {
    if (keep.indexOf(c) < 0) { c.remove(); return; }
    c.classList.toggle('is-past', c.dataset.date < td);
    c.classList.toggle('is-today', c.dataset.date === td);
  });
  if (keep.length) {
    var a = keep[0].dataset.date.split('-'), z = keep[keep.length - 1].dataset.date.split('-');
    var head = cal.querySelector('.cal-month');
    head.innerHTML = '<b>' + (+a[1]) + '월 ' + (+a[2]) + '일 ~ ' + (+z[1]) + '월 ' + (+z[2]) + '일</b> 채용 마감 일정';
  }
  var btns = [].slice.call(cal.querySelectorAll('button.cal-day'));
  var lists = [].slice.call(document.querySelectorAll('.cal-list'));
  function pick(day) {
    btns.forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.day === day ? 'true' : 'false'); });
    lists.forEach(function (l) { l.hidden = l.dataset.day !== day; });
  }
  btns.forEach(function (b) { b.addEventListener('click', function () { pick(b.dataset.day); }); });
  var t = new Date(), today = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
  var next = btns.filter(function (b) { return b.dataset.day >= today; })[0] || btns[btns.length - 1];
  if (next) pick(next.dataset.day);
})();

// 한 줄 롤링(널싱튜브): 4.5초마다 한 칸씩, 끝이면 처음으로. 마우스를 올리거나 손으로 만지면 멈춤
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('[data-roll]').forEach(function (list) {
    var box = list.closest('section') || document;
    var prev = box.querySelector('[data-roll-prev]'), next = box.querySelector('[data-roll-next]');
    function step() { var li = list.children[0]; return li ? li.getBoundingClientRect().width + parseFloat(getComputedStyle(list).columnGap || 0) : list.clientWidth; }
    function atEnd() { return list.scrollLeft + list.clientWidth >= list.scrollWidth - 4; }
    function go(dir) {
      if (dir > 0 && atEnd()) list.scrollTo({ left: 0 });
      else if (dir < 0 && list.scrollLeft <= 4) list.scrollTo({ left: list.scrollWidth });
      else list.scrollBy({ left: dir * step() });
    }
    if (prev) prev.addEventListener('click', function () { go(-1); });
    if (next) next.addEventListener('click', function () { go(1); });
    if (reduce) return;
    var timer = null, hold = false, seen = false;
    function tick() { if (!hold && seen && !document.hidden) go(1); }
    timer = setInterval(tick, 4500);
    ['mouseenter', 'focusin', 'pointerdown', 'touchstart'].forEach(function (e) { list.addEventListener(e, function () { hold = true; }, { passive: true }); });
    ['mouseleave', 'focusout'].forEach(function (e) { list.addEventListener(e, function () { hold = false; }); });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { seen = es[0].isIntersecting; }).observe(list); else seen = true;
  });
})();

// 광고 롤링배너: 한 번에 여러 개(PC 4개 · 태블릿 3개 · 휴대폰 2개) 보이고 4초마다 한 칸씩. 끝이면 처음으로. 점을 누르면 그 자리로
// 손가락으로 밀어서 넘기기(가로로 40px 이상 밀면 dir = 1 다음 / -1 이전). 민 뒤에는 링크가 눌리지 않게 막음
function swipe(el, cb) {
  var x0 = null, y0 = 0, moved = false;
  el.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; moved = false; }, { passive: true });
  el.addEventListener('touchend', function (e) {
    if (x0 === null) return;
    var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { moved = true; cb(dx < 0 ? 1 : -1); }
  }, { passive: true });
  el.addEventListener('click', function (e) { if (moved) { e.preventDefault(); moved = false; } }, true);
}
window.ntSwipe = swipe;

(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('[data-ad]').forEach(function (ad) {
    var track = ad.querySelector('.ad-track'), slides = [].slice.call(track.children), dots = ad.querySelector('.ad-dots'), i = 0, hold = false;
    function per() { return Math.max(1, Math.round(track.clientWidth / (slides[0].getBoundingClientRect().width || 1))); }
    function steps() { return Math.max(1, slides.length - per() + 1); }
    function draw() {
      dots.innerHTML = '';
      if (steps() < 2) return;
      for (var k = 0; k < steps(); k++) (function (k) {
        var b = document.createElement('button');
        b.type = 'button'; b.setAttribute('aria-label', (k + 1) + '번째 광고부터 보기');
        b.addEventListener('click', function () { go(k); });
        dots.appendChild(b);
      })(k);
    }
    function go(k) {
      var n = steps(), v = per();
      i = (k + n) % n;
      var gap = parseFloat(getComputedStyle(track).columnGap) || 0;
      track.style.transform = 'translateX(' + (-i * (slides[0].getBoundingClientRect().width + gap)) + 'px)';
      slides.forEach(function (s, m) { var on = m >= i && m < i + v; s.setAttribute('aria-hidden', on ? 'false' : 'true'); var a = s.querySelector('a'); if (a) a.tabIndex = on ? 0 : -1; });
      [].forEach.call(dots.children, function (d, m) { d.setAttribute('aria-current', m === i ? 'true' : 'false'); });
    }
    draw(); go(0);
    // PC: 좌우 화살표 / 휴대폰: 밀어서 넘기기
    [['prev', '‹', '이전 광고', -1], ['next', '›', '다음 광고', 1]].forEach(function (d) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'roll-arrow roll-arrow--' + d[0]; b.textContent = d[1]; b.setAttribute('aria-label', d[2]);
      b.addEventListener('click', function () { go(i + d[3]); });
      ad.appendChild(b);
    });
    swipe(track, function (dir) { go(i + dir); });
    var rt = null;
    window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { draw(); go(Math.min(i, steps() - 1)); }, 150); });
    ['mouseenter', 'focusin'].forEach(function (e) { ad.addEventListener(e, function () { hold = true; }); });
    ['mouseleave', 'focusout'].forEach(function (e) { ad.addEventListener(e, function () { hold = false; }); });
    if (!reduce) setInterval(function () { if (!hold && !document.hidden && steps() > 1) go(i + 1); }, 4000);
  });
})();

/* ---------- 관리자가 미공개로 돌린 기사: 다른 기사 목록·첫 화면에서도 감춤 (data/hidden.json) ---------- */
(function () {
  if (!window.fetch) return;
  fetch('/data/hidden.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : { ids: [] }; }).then(function (d) {
    (d.ids || []).forEach(function (id) {
      document.querySelectorAll('a[href$="news/' + id + '.html"]').forEach(function (a) {
        if (a.closest('#boardList')) return;
        var box = a.closest('li, article.card, .ring-card') || a;
        box.style.display = 'none';
      });
    });
  }).catch(function () {});
})();

/* 기사 본문을 복사하면 붙여넣을 때 출처 문구가 같이 들어가게 */
(function () {
  var SRC = '출처 : 간호사타임즈(https://www.fornurse.co.kr/)';
  document.addEventListener('copy', function (e) {
    var sel = window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed || !e.clipboardData) return;
    var node = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentNode);
    if (!node || !node.closest || !node.closest('article') || node.closest('input, textarea, .cmt')) return;
    var text = sel.toString();
    if (!text.trim()) return;
    var box = document.createElement('div');
    box.appendChild(sel.getRangeAt(0).cloneContents());
    e.clipboardData.setData('text/plain', text + '\n\n' + SRC);
    e.clipboardData.setData('text/html', box.innerHTML + '<p><br></p><p>출처 : 간호사타임즈(<a href="https://www.fornurse.co.kr/">https://www.fornurse.co.kr/</a>)</p>');
    e.preventDefault();
  });
})();

// 방문·조회수 세기 (댓글 서버 /api/hit). 같은 창에서 같은 쪽을 다시 열면 한 번만 셈. 관리자 화면·미공개 기사는 안 셈
(function () {
  if (navigator.webdriver || /\/admin\//.test(location.pathname)) return;
  if (document.querySelector('[data-hidden]')) return;
  var m = location.pathname.match(/\/news\/(\d+)\.html$/);
  var a = m ? m[1] : '';
  var key = 'nt-hit:' + location.pathname;
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch (e) {}
  setTimeout(function () {
    var api = ((window.NT_CONFIG || {}).commentsApi || 'https://nursetimes-comments.fornurse2008.workers.dev').replace(/\/+$/, '');
    var body = JSON.stringify({ a: a });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(api + '/api/hit', new Blob([body], { type: 'text/plain' }))) return;
    } catch (e) {}
    fetch(api + '/api/hit', { method: 'POST', body: body, keepalive: true, mode: 'no-cors' }).catch(function () {});
  }, 800);
})();

/* 널스탐방 사진: 사람 얼굴이 잘리지 않고 칸 가운데 오도록 사진 위치·크기 맞추기 (첫 화면·널스탐방 목록·기사 검색 결과)
   얼굴 위치는 data/faces.json (.github/scripts/faces.py 가 만듦: [가로, 세로, 너비, 높이, 파일크기] 비율).
   - 칸을 가로3×세로3 으로 나눈 가운데 한 칸에 얼굴이 꽉 차도록 사진을 키우거나 줄이고 옮김 → 모든 사진의 얼굴 크기·위치가 같아짐
   - 그렇게 했을 때 사진이 모자라는 곳만 흰 여백
   - 얼굴을 못 찾은 사진(그림 등): 칸을 꽉 채우고 위쪽(머리 쪽)을 보이게 */
(function () {
  var p = location.pathname.replace(/\/+$/, '/');
  if (!/(^\/$|\/index\.html$|\/visit\.html$|\/search\.html$)/.test(p)) return;
  if (!window.fetch) return;
  fetch('data/faces.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (F) {
    function reset(im) {
      im.style.objectFit = '';
      im.style.backgroundImage = '';
      im.style.backgroundColor = '';
    }
    function fit(im) {
      var f = im._face, nw = im.naturalWidth, nh = im.naturalHeight, bw = im.clientWidth, bh = im.clientHeight;
      if (!nw || !nh || !bw || !bh) return;
      // faces.json 에 "whole" 로 적힌 사진: 사진 전체를 보이고 남는 곳은 흰 여백
      if (f[0] === 'whole') { reset(im); im.style.objectFit = 'contain'; im.style.objectPosition = '50% 50%'; im.style.backgroundColor = '#fff'; return; }
      if (f.length < 4) { reset(im); im.style.objectPosition = '50% 10%'; return; }
      var br = getComputedStyle(im).borderTopLeftRadius, round = /%$/.test(br) ? parseFloat(br) >= 45 : parseFloat(br) >= Math.min(bw, bh) * 0.45;
      // 칸을 가로3×세로3 으로 나눴을 때 가운데 한 칸에 얼굴이 꽉 차게 (동그란 작은 칸은 가운데 절반)
      var cell = round ? 1 / 2 : 1 / 3;
      var s = Math.min(bw * cell / (f[2] * nw), bh * cell / (f[3] * nh));
      // 얼굴이 사진 대부분인 사진은 사진 전체가 칸에 딱 맞는 크기보다 더 작게는 줄이지 않음 (사방 여백 방지)
      s = Math.max(s, Math.min(bw / nw, bh / nh));
      var dw = nw * s, dh = nh * s;
      // 얼굴이 가운데 칸 안에 있는 한도에서, 흰 여백이 덜 생기는 쪽으로 옮김
      function place(c, fw, d, b) {
        if (d < b) return (b - d) / 2; // 사진이 칸보다 좁으면 가운데에 두고 양쪽 여백을 똑같이
        var o = b / 2 - c * d, slack = fw * d > b * cell ? b * cell / 2 : (b * cell - fw * d) / 2;
        var lo = d >= b ? b - d : 0, hi = d >= b ? 0 : b - d;
        var want = Math.min(hi, Math.max(lo, o));
        return Math.min(o + slack, Math.max(o - slack, want));
      }
      var x = place(f[0], f[2], dw, bw), y = place(f[1], f[3], dh, bh);
      // 사진은 배경으로 크기·위치를 정해 그리고, 원래 사진은 칸 밖으로 치움 (사진이 모자라는 곳은 흰 여백)
      im.style.backgroundImage = 'url("' + im.currentSrc.replace(/"/g, '\\"') + '")';
      im.style.backgroundRepeat = 'no-repeat';
      im.style.backgroundSize = dw.toFixed(1) + 'px ' + dh.toFixed(1) + 'px';
      im.style.backgroundPosition = x.toFixed(1) + 'px ' + y.toFixed(1) + 'px';
      im.style.backgroundColor = '#fff';
      im.style.objectFit = 'none';
      im.style.objectPosition = '-99999px -99999px';
    }
    var on = [], ro = window.ResizeObserver ? new ResizeObserver(function (es) { es.forEach(function (e) { fit(e.target); }); }) : null;
    function attach(im) {
      if (im._face) return;
      var f = F[new URL(im.getAttribute('src'), location.href).pathname];
      if (!f || !f.length) return;
      im._face = f; on.push(im);
      if (im.complete) fit(im);
      im.addEventListener('load', function () { fit(im); });
      if (ro) ro.observe(im);
    }
    function scan(root) { [].forEach.call(root.querySelectorAll ? root.querySelectorAll('img[src*="/news/"]') : [], attach); if (root.matches && root.matches('img[src*="/news/"]')) attach(root); }
    scan(document);
    // 검색 결과처럼 나중에 붙는 목록도 맞춤
    if (window.MutationObserver) new MutationObserver(function (ms) { ms.forEach(function (m) { [].forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) scan(n); }); }); }).observe(document.body, { childList: true, subtree: true });
    if (!ro) { var t; window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(function () { on.forEach(fit); }, 150); }); }
  }).catch(function () {});
})();
