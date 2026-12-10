// 광고 롤링배너 목록 — 여기 한 곳만 고치면 첫 화면과 모든 카테고리 페이지 하단 배너가 함께 바뀝니다.
// 이미지는 600×300, assets/img/ad/ 폴더에 넣고, 링크가 없으면 url 을 '' 로 두세요.
// 이미지를 바꾸면 V 숫자도 바꿔 주세요(브라우저가 예전 이미지를 다시 쓰지 않도록).
(function () {
  var V = '202612101130';
  var ADS = [
    { img: 'fornurse.png',   alt: '포널스',             url: 'https://fornursebook.com/' },
    { img: 'enursing.png',   alt: '이널싱',             url: 'https://www.fornurse.kr/main/index.jsp' },
    { img: 'writers.png',    alt: '한국간호사작가협회', url: 'http://fornursechannel.com/' },
    { img: 'rnziya.png',     alt: '알엔지야 유튜브',    url: 'https://www.youtube.com/@TV-eo6je' },
    { img: 'rn-theboy.png',  alt: '소년간호사 유튜브',  url: 'https://www.youtube.com/@rn_theboy' },
    { img: 'ad-inquiry.png', alt: '광고문의',           url: '' }
  ];
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var html = ADS.map(function (a) {
    var img = '<img src="/assets/img/ad/' + esc(a.img) + '?v=' + V + '" alt="' + esc(a.alt) + '" width="600" height="300" loading="lazy">';
    return '<li>' + (a.url ? '<a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + img + '</a>' : img) + '</li>';
  }).join('');
  document.querySelectorAll('[data-ad] .ad-track').forEach(function (t) { t.innerHTML = html; });
})();
