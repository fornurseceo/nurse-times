// 오른쪽 사이드 '많이 본 기사'와 '널스채용' 사이 이널싱 강의 롤링배너 — 여기 한 곳만 고치면 모든 카테고리·기사 페이지가 함께 바뀝니다.
// 이미지는 3:2 비율(1000×667 권장), assets/img/lecture/ 폴더에 넣으세요. 이미지를 바꾸면 V 숫자도 바꿔 주세요.
(function () {
  // 많이 본 기사: 5위까지만 보이고 [더보기]를 누르면 10위까지 펼침
  var best = document.querySelector('aside.side .best-list');
  if (best && best.children.length > 5) {
    best.classList.add('is-folded');
    var more = document.createElement('button');
    more.type = 'button'; more.className = 'best-more'; more.setAttribute('aria-expanded', 'false');
    more.textContent = '더보기 +';
    more.addEventListener('click', function () {
      var open = best.classList.toggle('is-folded') === false;
      more.setAttribute('aria-expanded', open ? 'true' : 'false');
      more.textContent = open ? '접기 −' : '더보기 +';
    });
    best.parentNode.insertBefore(more, best.nextSibling);
  }
})();
(function () {
  var V = '202612231745';
  var LECTURES = [
    { img: 'surgical-emr.webp', title: '환자 파악의 사고 흐름 : EMR로 배우는 외과 수술환자의 모든 것',
      url: 'https://www.fornurse.kr/course/course_view.jsp?id=211827&cid=117764#course-view-211827' },
    { img: 'au-interview-2.webp', title: '호주 병원 면접 : 합격자가 가장 먼저 준비한 것',
      url: 'https://www.fornurse.kr/course/course_view.jsp?id=211232&cid=117197#course-view-211232' },
    { img: 'clinical-thinking-2.webp', title: '사례로 이해하는 임상적 사고 레벨업',
      url: 'https://www.fornurse.kr/course/course_view.jsp?id=207846&cid=117198#course-view-207846' },
    { img: 'ns-icu-2.webp', title: '신경외과 ICU프셉의 실무 비법노트',
      url: 'https://www.fornurse.kr/course/course_view.jsp?id=207031&cid=117198#course-view-207031' },
    { img: 'dialysis-1-2.webp', title: '특수 파트 인공신장실 적응하기 1회차 기본편',
      url: 'https://www.fornurse.kr/course/course_view.jsp?id=187130&cid=117198#course-view-187130' },
    { img: 'ward-routine-2.webp', title: '병동 3교대 루틴 업무 뽀개기',
      url: 'https://www.fornurse.kr/course/course_view.jsp?id=186286&cid=117198#course-view-186286' }
  ];
  var anchor = document.querySelector('aside.side .job-banner');
  if (!anchor || !LECTURES.length) return;
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var box = document.createElement('section');
  box.className = 'lec-roll';
  box.setAttribute('aria-label', '이널싱 추천 강의');
  box.innerHTML = '<p class="lec-label">이널싱 추천 강의</p><div class="lec-frame">' +
    LECTURES.map(function (l, k) {
      return '<a class="lec-slide' + (k ? '' : ' is-on') + '" href="' + esc(l.url) + '" target="_blank" rel="noopener"' + (k ? ' aria-hidden="true" tabindex="-1"' : '') + '>' +
        '<img src="/assets/img/lecture/' + esc(l.img) + '?v=' + V + '" alt="' + esc(l.title) + '" width="1000" height="667"' + (k ? ' loading="lazy"' : '') + '>' +
        '<span class="lec-title">' + esc(l.title) + '</span>' +
        '<span class="lec-go">클릭 시 강의로 바로 이동 ›</span></a>';
    }).join('') + '</div><div class="lec-dots"></div>';
  anchor.parentNode.insertBefore(box, anchor);      // 많이 본 기사 → 이널싱 강의 → 널스채용
  var slides = [].slice.call(box.querySelectorAll('.lec-slide')), dots = box.querySelector('.lec-dots'), i = 0, hold = false;
  if (slides.length < 2) return;
  slides.forEach(function (_, k) {
    var b = document.createElement('button');
    b.type = 'button'; b.setAttribute('aria-label', (k + 1) + '번 강의 보기');
    b.addEventListener('click', function () { go(k); });
    dots.appendChild(b);
  });
  function go(n) {
    i = (n + slides.length) % slides.length;
    slides.forEach(function (s, k) {
      var on = k === i; s.classList.toggle('is-on', on);
      s.setAttribute('aria-hidden', on ? 'false' : 'true'); s.tabIndex = on ? 0 : -1;
    });
    [].forEach.call(dots.children, function (d, k) { d.setAttribute('aria-current', k === i ? 'true' : 'false'); });
  }
  go(0);
  // PC: 좌우 화살표 / 휴대폰: 밀어서 넘기기 (밀기 함수는 main.js 의 ntSwipe)
  var frame = box.querySelector('.lec-frame');
  [['prev', '‹', '이전 강의', -1], ['next', '›', '다음 강의', 1]].forEach(function (d) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'roll-arrow roll-arrow--' + d[0]; b.textContent = d[1]; b.setAttribute('aria-label', d[2]);
    b.addEventListener('click', function () { go(i + d[3]); });
    frame.appendChild(b);
  });
  var sw = function () { if (window.ntSwipe) window.ntSwipe(frame, function (dir) { go(i + dir); }); else setTimeout(sw, 200); };
  sw();
  box.addEventListener('mouseenter', function () { hold = true; });
  box.addEventListener('mouseleave', function () { hold = false; });
  box.addEventListener('focusin', function () { hold = true; });
  box.addEventListener('focusout', function () { hold = false; });
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    setInterval(function () { if (!hold && !document.hidden) go(i + 1); }, 4000);
})();
