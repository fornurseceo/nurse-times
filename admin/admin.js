/* 간호사타임즈 관리자 화면
 *  로그인·댓글·기사 접수는 댓글 서버(js/config.js 의 commentsApi, cloudflare/comments/worker.js)를 거침
 *  기사 목록·기사 내용은 사이트에 올라가 있는 html 을 그대로 읽어 옴 */
(function () {
  'use strict';
  var API = ((window.NT_CONFIG || {}).commentsApi || '').replace(/\/+$/, '');
  var BOARDS = [['hospital', '병원뉴스'], ['university', '대학뉴스'], ['visit', '널스탐방'], ['jobs', '널스채용'],
    ['library', '널싱서재'], ['enursing', '이널싱'], ['paper', '간호논문'], ['tube', '널싱튜브']];
  // 소분류 (게시판 탭과 같은 이름)
  var SUBS = { visit: ['국내 간호사', '국제 간호사', '예비 간호사'], jobs: ['채용공고', '채용트렌드'],
    library: ['임상책', '국제간호', '에세이'], enursing: ['간호교육', '국가시험', '국제간호'] };
  function fillSub(board, cur) {
    var list = SUBS[board] || [];
    $('#wSubWrap').hidden = !list.length;
    $('#wSub').innerHTML = '<option value="">소분류 고르기</option>' + list.map(function (s) { return '<option>' + s + '</option>'; }).join('');
    $('#wSub').value = cur && list.indexOf(cur) >= 0 ? cur : '';
  }
  var BNAME = {}; BOARDS.forEach(function (b) { BNAME[b[0]] = b[1]; });
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  var TOKEN_KEY = 'nt-admin-token';
  var PENDING_KEY = 'nt-admin-pending';

  /* ---------- 서버 ---------- */
  function token() {
    var t = localStorage.getItem(TOKEN_KEY) || '';
    return Number(t.split('.')[0]) > Date.now() ? t : '';
  }
  function call(method, path, body, raw) {
    return fetch(API + path, {
      method: method,
      headers: Object.assign({ Authorization: 'Bearer ' + token() }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? (raw ? body : JSON.stringify(body)) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401 && d.login) { logout(); throw new Error('로그인이 풀렸습니다. 다시 로그인해 주세요.'); }
        if (!r.ok) throw new Error(d.error || '잠시 후 다시 시도해 주세요.');
        return d;
      });
    });
  }
  function toast(msg, ms) {
    var t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, ms || 3500);
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* ---------- 로그인 ---------- */
  function showApp() {
    var ok = !!token();
    $('#login').hidden = ok; $('#app').hidden = !ok;
    if (ok && !showApp.done) { showApp.done = true; start(); }
    if (!ok) $('#loginPw').focus();
  }
  function logout() { localStorage.removeItem(TOKEN_KEY); showApp.done = false; location.reload(); }
  $('#loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = $('#loginMsg'); msg.textContent = '';
    if (!API) { msg.textContent = 'js/config.js 에 댓글 서버 주소가 없습니다.'; return; }
    fetch(API + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#loginPw').value }) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || '로그인하지 못했습니다.'); return d; }); })
      .then(function (d) { localStorage.setItem(TOKEN_KEY, d.token); $('#loginPw').value = ''; showApp(); })
      .catch(function (err) { msg.textContent = err.message; });
  });
  $('#logout').addEventListener('click', logout);

  /* ---------- 탭 ---------- */
  function tab(name) {
    $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === name); });
    $$('[data-panel]').forEach(function (p) { p.hidden = p.dataset.panel !== name; });
    if (name === 'comments' && !cmt.loaded) loadComments(true);
    if (name === 'status') loadStatus();
    if (name === 'stats') loadStats();
    if (name === 'write' && !write.id && !write.dirty) resetWrite();
    window.scrollTo(0, 0);
  }
  $('#tabs').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) tab(b.dataset.tab); });

  function start() {
    var opts = '<option value="">전체 게시판</option>' + BOARDS.map(function (b) { return '<option value="' + b[0] + '">' + b[1] + '</option>'; }).join('');
    $('#listBoard').innerHTML = opts;
    $('#wBoard').innerHTML = '<option value="">게시판 고르기</option>' + BOARDS.map(function (b) { return '<option value="' + b[0] + '">' + b[1] + '</option>'; }).join('');
    loadList();
    loadStatus(true);
    setInterval(function () { if (!$('[data-panel="status"]').hidden) loadStatus(); else loadStatus(true); }, 20000);
  }

  /* ---------- 조회수 ---------- */
  function kstToday() { return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); }
  function loadStats() {
    var dayIn = $('#stDay');
    if (!dayIn.value) dayIn.value = kstToday();
    $('#stSum').textContent = '불러오는 중…';
    $('#stBody').innerHTML = '';
    fetch(API + '/api/stats?day=' + dayIn.value, { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (d) {
        var names = {}; BOARDS.forEach(function (b) { names[b[0]] = b[1]; });
        $('#stSum').innerHTML = '<p><b>' + d.day + '</b> · 방문자 <b>' + d.visitors.toLocaleString() + '</b>명 · 전체 쪽 조회 <b>' +
          d.pageviews.toLocaleString() + '</b>회 · 기사 조회 <b>' + d.articleViews.toLocaleString() + '</b>회</p>';
        $('#stBody').innerHTML = d.top.length ? d.top.map(function (x, i) {
          var it = (list.map || {})[x.article] || {};
          return '<tr><td class="c-no">' + (i + 1) + '</td><td class="c-no">' + x.article + '</td><td><a href="/news/' + x.article + '.html" target="_blank" rel="noopener">' +
            esc(it.title || '(제목 불러오는 중이거나 삭제된 기사)') + '</a></td><td class="c-board">' + (names[it.board] || '') + '</td><td class="c-state">' + x.n.toLocaleString() + '</td></tr>';
        }).join('') : '<tr><td colspan="5">이 날은 아직 기록이 없습니다.</td></tr>';
      })
      .catch(function () { $('#stSum').textContent = '불러오지 못했습니다. 댓글 서버에 새 코드가 올라갔는지 확인해 주세요.'; });
  }
  $('#stReload').addEventListener('click', loadStats);
  $('#stDay').addEventListener('change', loadStats);

  /* ---------- 접수해 둔 일 (반영될 때까지 표시) ---------- */
  function pending() {
    try {
      var p = JSON.parse(localStorage.getItem(PENDING_KEY)) || [];
      return p.filter(function (x) { return Date.now() - x.at < 30 * 60 * 1000; });   // 30분 지나면 잊음
    } catch (e) { return []; }
  }
  function addPending(x) { var p = pending(); x.at = Date.now(); p.push(x); localStorage.setItem(PENDING_KEY, JSON.stringify(p)); }
  function busyOf(id) { return pending().filter(function (x) { return String(x.id) === String(id); }).pop(); }
  var ACT = { create: '등록', edit: '수정', hide: '미공개', show: '공개', delete: '삭제' };

  function submitJob(job, label) {
    var body = JSON.stringify({ content: JSON.stringify(job), encoding: 'utf-8' });
    return call('POST', '/api/admin/jobs?label=' + encodeURIComponent(label), body, true).then(function (d) {
      addPending({ id: job.id || '', action: job.action, label: label });
      loadStatus(true);
      return d;
    });
  }

  /* ---------- 기사 목록 ---------- */
  var list = { items: [], page: 1, per: 30 };
  function loadList() {
    $('#listNote').textContent = '불러오는 중…';
    var all = [];
    return Promise.all(BOARDS.map(function (b) {
      return fetch('/' + b[0] + '.html', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (h) {
        var doc = new DOMParser().parseFromString(h, 'text/html');
        $$('#boardList > li', doc).forEach(function (li) {
          var a = li.querySelector('a'), m = a && a.getAttribute('href').match(/news\/(\d+)\.html/);
          if (!m) return;
          var by = li.querySelector('.byline'), span = by && by.querySelector('span');
          all.push({
            id: m[1], board: b[0], title: (li.querySelector('h2') || {}).textContent || '',
            who: by ? by.firstChild && by.firstChild.nodeType === 3 ? by.firstChild.nodeValue.trim() : '' : '',
            date: span ? span.textContent.trim() : '', off: li.hasAttribute('data-off')
          });
        });
      });
    })).then(function () {
      all.sort(function (a, b) { return b.id - a.id; });
      list.items = all; list.map = {};
      all.forEach(function (x) { list.map[x.id] = x; });
      renderList();
    }).catch(function () { $('#listNote').textContent = '목록을 불러오지 못했습니다. 새로고침을 눌러 주세요.'; });
  }
  function renderList() {
    var b = $('#listBoard').value, st = $('#listState').value, q = $('#listQ').value.trim().toLowerCase();
    var rows = list.items.filter(function (x) {
      if (b && x.board !== b) return false;
      if (st === 'on' && x.off) return false;
      if (st === 'off' && !x.off) return false;
      return !q || x.id === q || (x.title + ' ' + x.who).toLowerCase().indexOf(q) >= 0;
    });
    var pages = Math.max(1, Math.ceil(rows.length / list.per));
    list.page = Math.min(list.page, pages);
    $('#listNote').textContent = '총 ' + rows.length.toLocaleString() + '건' + (list.items.filter(function (x) { return x.off; }).length ? ' (미공개 ' + list.items.filter(function (x) { return x.off; }).length + '건 포함 전체 중)' : '');
    $('#listBody').innerHTML = rows.slice((list.page - 1) * list.per, list.page * list.per).map(function (x) {
      var busy = busyOf(x.id);
      return '<tr class="' + (x.off ? 'off ' : '') + (busy ? 'busy' : '') + '" data-id="' + x.id + '">' +
        '<td>' + x.id + '</td><td>' + BNAME[x.board] + '</td>' +
        '<td class="t-title"><a href="/news/' + x.id + '.html" target="_blank" rel="noopener">' + esc(x.title) + '</a></td>' +
        '<td>' + esc(x.who) + '</td><td>' + esc(x.date) + '</td>' +
        '<td>' + (busy ? '<span class="tag busy">' + ACT[busy.action] + ' 반영 중</span>' : x.off ? '<span class="tag off">미공개</span>' : '<span class="tag">공개</span>') + '</td>' +
        '<td><div class="c-act-in"><button class="btn btn-line btn-sm" data-do="edit">수정</button>' +
        (x.off ? '<button class="btn btn-gray btn-sm" data-do="show">공개</button>' : '<button class="btn btn-gray btn-sm" data-do="hide">미공개</button>') +
        '<button class="btn btn-red btn-sm" data-do="delete">삭제</button></div></td></tr>';
    }).join('') || '<tr><td colspan="7" style="text-align:center;color:#999;padding:30px">기사가 없습니다.</td></tr>';
    var nav = '';
    if (pages > 1) {
      var s = Math.max(1, list.page - 4), e = Math.min(pages, s + 9);
      if (s > 1) nav += '<button data-p="1">처음</button>';
      for (var i = s; i <= e; i++) nav += '<button data-p="' + i + '"' + (i === list.page ? ' class="on"' : '') + '>' + i + '</button>';
      if (e < pages) nav += '<button data-p="' + pages + '">끝</button>';
    }
    $('#listPages').innerHTML = nav;
  }
  ['#listBoard', '#listState'].forEach(function (s) { $(s).addEventListener('change', function () { list.page = 1; renderList(); }); });
  $('#listQ').addEventListener('input', function () { list.page = 1; renderList(); });
  $('#listReload').addEventListener('click', loadList);
  $('#listPages').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { list.page = +b.dataset.p; renderList(); window.scrollTo(0, 0); } });
  $('#listBody').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-do]'); if (!b) return;
    var id = b.closest('tr').dataset.id, x = list.map[id], d = b.dataset.do;
    if (d === 'edit') return openEdit(id);
    var q = { hide: '이 기사를 미공개로 돌릴까요?\n(목록·첫 화면에서 빠지고, 기사 주소로 들어오면 "비공개 기사"로 보입니다. 나중에 다시 공개할 수 있습니다.)',
      show: '이 기사를 다시 공개할까요?',
      delete: '이 기사를 완전히 삭제할까요?\n기사와 사진이 사이트에서 지워집니다. 되돌리려면 개발 작업이 필요합니다.' }[d];
    if (!confirm('[' + id + '] ' + x.title + '\n\n' + q)) return;
    b.disabled = true;
    submitJob({ action: d, id: id }, '기사 ' + ACT[d] + ' · ' + id + ' ' + x.title.slice(0, 60))
      .then(function () { toast('접수했습니다. 약 5분 뒤 사이트에 반영됩니다.'); renderList(); })
      .catch(function (err) { b.disabled = false; alert(err.message); });
  });

  /* ---------- 기사 쓰기 / 수정 ---------- */
  var write = { id: '', dirty: false };
  var ed = $('#editor');

  function resetWrite() {
    write.id = ''; write.dirty = false;
    $('#writeTitle').textContent = '기사 쓰기';
    $('#writeSubmit').textContent = '바로 올리기';
    $('#wBoard').disabled = false; $('#wBoard').value = ''; fillSub('');
    $('#wReporter').value = localStorage.getItem('nt-admin-reporter') || '';
    $('#wTitle').value = ''; $('#wSubs').value = ''; ed.innerHTML = '';
    $('#writeMsg').textContent = '';
  }
  function openEdit(id) {
    tab('write');
    $('#writeTitle').textContent = '기사 수정 · ' + id + ' 불러오는 중…';
    fetch('/news/' + id + '.html', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('기사를 찾지 못했습니다.'); return r.text();
    }).then(function (h) {
      var doc = new DOMParser().parseFromString(h, 'text/html');
      var crumb = $$('.crumbs a', doc).map(function (a) { return (a.getAttribute('href') || '').replace(/^.*\//, '').replace('.html', ''); }).filter(function (b) { return BNAME[b]; })[0];
      write.id = id; write.dirty = false;
      $('#writeTitle').textContent = '기사 수정 · ' + id;
      $('#writeSubmit').textContent = '수정 올리기';
      $('#wBoard').value = crumb || ''; $('#wBoard').disabled = true;
      var c3 = $$('.crumbs li', doc)[2];
      fillSub(crumb, c3 ? c3.textContent.trim() : '');
      $('#wReporter').value = (($('.byline b', doc) || {}).textContent || '').trim();
      $('#wTitle').value = (($('.art-title', doc) || {}).textContent || '').trim();
      $('#wSubs').value = $$('.art-sub li', doc).map(function (li) { return li.textContent.trim(); }).join('\n');
      ed.innerHTML = ($('#artBody', doc) || {}).innerHTML || '';
      prepEditor();
      $('#writeMsg').textContent = '';
    }).catch(function (err) { alert(err.message); resetWrite(); });
  }
  $('#wBoard').addEventListener('change', function () { fillSub(this.value); write.dirty = true; });
  $('#wSub').addEventListener('change', function () { write.dirty = true; });
  $('#writeCancel').addEventListener('click', function () {
    if (write.dirty && !confirm('쓰던 내용을 버릴까요?')) return;
    resetWrite(); tab('list');
  });
  ['#wTitle', '#wSubs', '#wReporter'].forEach(function (s) { $(s).addEventListener('input', function () { write.dirty = true; }); });
  ed.addEventListener('input', function () { write.dirty = true; });
  window.addEventListener('beforeunload', function (e) { if (write.dirty) { e.preventDefault(); e.returnValue = ''; } });

  // 사진 설명 칸은 바로 고칠 수 있게, 나머지 사진 영역은 통째로 다룸
  function prepEditor() {
    $$('figure', ed).forEach(function (f) {
      f.setAttribute('contenteditable', 'false');
      var cap = f.querySelector('figcaption');
      if (!cap) { cap = document.createElement('figcaption'); f.appendChild(cap); }
      cap.setAttribute('contenteditable', 'true');
    });
    $$('iframe', ed).forEach(function (f) {
      if (f.parentNode === ed || f.parentNode.tagName !== 'FIGURE') {
        var fig = document.createElement('figure'); f.parentNode.insertBefore(fig, f); fig.appendChild(f);
        fig.setAttribute('contenteditable', 'false');
      }
    });
  }
  // 사진·영상을 누르면 자리(왼쪽·가운데·오른쪽), 크기, 링크, 빼기 단추가 나옴
  var lastFig = null;                               // 마지막으로 넣거나 고른 사진
  function unselect(except) {
    $$('figure.sel', ed).forEach(function (f) {
      if (f === except) return;
      f.classList.remove('sel'); var t = f.querySelector('.fig-tools'); if (t) t.remove();
    });
  }
  function figTools(fig) {
    var old = fig.querySelector('.fig-tools'); if (old) old.remove();
    var isImg = !!fig.querySelector('img');
    var pos = fig.classList.contains('fig-left') ? 'left' : fig.classList.contains('fig-right') ? 'right' : 'center';
    var size = fig.classList.contains('fig-s') ? 's' : fig.classList.contains('fig-m') ? 'm' : 'l';
    var link = fig.querySelector('a[href]');
    var btn = function (k, v, label, on) { return '<button type="button" data-' + k + '="' + v + '"' + (on ? ' class="on"' : '') + '>' + label + '</button>'; };
    var h = '<div class="fig-row">' + btn('pos', 'left', '◧ 왼쪽(글자 옆)', pos === 'left') + btn('pos', 'center', '가운데', pos === 'center') + btn('pos', 'right', '오른쪽(글자 옆) ◨', pos === 'right') + '</div>';
    h += '<div class="fig-row"><span>크기</span>' + btn('size', 's', '작게', size === 's') + btn('size', 'm', '보통', size === 'm') + btn('size', 'l', '크게', size === 'l') + '</div>';
    h += '<div class="fig-row">' + (isImg ? btn('act', 'link', link ? '링크 바꾸기' : '🔗 링크 넣기') + (link ? btn('act', 'unlink', '링크 빼기') : '') : '') +
      '<button type="button" data-act="del" class="del">' + (isImg ? '사진 빼기' : '영상 빼기') + '</button></div>';
    if (link) h += '<div class="fig-row fig-url">' + esc(link.getAttribute('href')) + '</div>';
    var t = document.createElement('div'); t.className = 'fig-tools'; t.innerHTML = h;
    fig.appendChild(t);
  }
  ed.addEventListener('click', function (e) {
    if (e.target.closest('a')) e.preventDefault();          // 편집 중에는 링크를 눌러도 이동하지 않게
    var fig = e.target.closest('figure');
    unselect(fig);
    var tb = e.target.closest('.fig-tools button');
    if (tb) {
      var d = tb.dataset;
      if (d.act === 'del') { fig.remove(); write.dirty = true; return; }
      if (d.pos) {
        fig.classList.remove('fig-left', 'fig-right');
        if (d.pos !== 'center') fig.classList.add('fig-' + d.pos);
      }
      if (d.size) { fig.classList.remove('fig-s', 'fig-m'); if (d.size !== 'l') fig.classList.add('fig-' + d.size); }
      if (d.act === 'link') {
        var img = fig.querySelector('img'), a = img.closest('a');
        var u = prompt('사진을 누르면 이동할 주소 (https://...)', a ? a.getAttribute('href') : 'https://');
        if (u === null) return;
        u = u.trim();
        if (!/^https?:\/\/\S+$/.test(u)) { alert('https:// 로 시작하는 주소를 넣어 주세요.'); return; }
        if (!a) { a = document.createElement('a'); img.parentNode.insertBefore(a, img); a.appendChild(img); }
        a.setAttribute('href', u); a.setAttribute('target', '_blank');
      }
      if (d.act === 'unlink') {
        var a2 = fig.querySelector('a[href]');
        if (a2) { while (a2.firstChild) a2.parentNode.insertBefore(a2.firstChild, a2); a2.remove(); }
      }
      figTools(fig); write.dirty = true; return;
    }
    if (fig && !e.target.closest('figcaption') && !fig.classList.contains('sel')) {
      fig.classList.add('sel'); figTools(fig); lastFig = fig;
    }
  });

  // 붙여 넣기: 글자만, 줄마다 문단
  ed.addEventListener('paste', function (e) {
    var text = (e.clipboardData || window.clipboardData).getData('text/plain');
    e.preventDefault();
    if (!text) return;
    var lines = text.replace(/\r/g, '').split(/\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    if (lines.length === 1 || e.target.closest('figcaption')) { document.execCommand('insertText', false, lines.join(' ')); return; }
    document.execCommand('insertHTML', false, lines.map(function (l) { return '<p>' + esc(l) + '</p>'; }).join(''));
  });

  var saved = null;   // 툴바를 누르기 전 커서 위치
  ed.addEventListener('keyup', keep); ed.addEventListener('mouseup', keep);
  function keep() { var s = window.getSelection(); if (s.rangeCount && ed.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange(); }
  function restore() {
    ed.focus();
    if (saved) { var s = window.getSelection(); s.removeAllRanges(); s.addRange(saved); }
  }
  function insertBlock(node) {
    restore();
    var s = window.getSelection(), at = s.rangeCount ? s.getRangeAt(0).startContainer : null;
    var blk = at && ed.contains(at) ? at : null;
    while (blk && blk.parentNode !== ed) blk = blk.parentNode;
    if (blk) blk.parentNode.insertBefore(node, blk.nextSibling); else ed.appendChild(node);
    if (!node.nextSibling) { var p = document.createElement('p'); p.innerHTML = '<br>'; ed.appendChild(p); }
    write.dirty = true;
  }
  function figure(src, cap) {
    var f = document.createElement('figure'); f.setAttribute('contenteditable', 'false');
    f.innerHTML = '<img src="' + src + '" alt=""><figcaption contenteditable="true">' + esc(cap || '') + '</figcaption>';
    return f;
  }

  // 사진 줄이기: 가로 1200px 넘으면 줄이고 jpg 로
  function shrink(src) {
    return new Promise(function (ok, no) {
      var img = new Image();
      img.onload = function () {
        var w = Math.min(1200, img.naturalWidth), h = Math.round(img.naturalHeight * w / img.naturalWidth);
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
        ok(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = function () { no(new Error('사진을 읽지 못했습니다.')); };
      img.src = src;
    });
  }
  function readFile(f) {
    return new Promise(function (ok) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.readAsDataURL(f); });
  }

  $('#toolbar').addEventListener('mousedown', function (e) { if (e.target.closest('button')) e.preventDefault(); });
  $('#toolbar').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var c = b.dataset.cmd;
    if (c === 'photo') return $('#photoFile').click();
    if (c === 'docx') return $('#docxFile').click();
    if (c && c.indexOf('al-') === 0) {        // 사진 정렬: 왼쪽(글자 옆)·가운데·오른쪽(글자 옆)
      var tf = $('figure.sel', ed) || (lastFig && ed.contains(lastFig) ? lastFig : null);
      if (!tf || !tf.querySelector('img')) { alert('정렬할 사진을 먼저 한 번 눌러 주세요.'); return; }
      tf.classList.remove('fig-left', 'fig-right');
      if (c !== 'al-center') tf.classList.add(c === 'al-left' ? 'fig-left' : 'fig-right');
      unselect(tf); tf.classList.add('sel'); figTools(tf); lastFig = tf; write.dirty = true; return;
    }
    restore();
    if (c === 'h3' || c === 'p') document.execCommand('formatBlock', false, '<' + c + '>');
    else if (c === 'bold' || c === 'undo' || c === 'redo' || c === 'unlink') document.execCommand(c);
    else if (c === 'link') {
      var u = prompt('연결할 주소 (https://...)', 'https://');
      if (u && /^https?:\/\/\S+$/.test(u)) { document.execCommand('createLink', false, u); $$('a', ed).forEach(function (a) { if (a.getAttribute('href') === u) a.target = '_blank'; }); }
    } else if (c === 'video') {
      var v = prompt('유튜브 주소를 넣어 주세요');
      var m = v && v.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/);
      if (!m) { if (v) alert('유튜브 주소를 알아보지 못했습니다.'); return; }
      var f = document.createElement('figure'); f.setAttribute('contenteditable', 'false');
      f.innerHTML = '<iframe src="https://www.youtube.com/embed/' + m[1] + '" width="560" height="315" title="영상" allowfullscreen></iframe>';
      insertBlock(f);
    }
    write.dirty = true;
  });
  $('#photoFile').addEventListener('change', function () {
    var files = Array.prototype.slice.call(this.files); this.value = '';
    files.reduce(function (p, f) {
      return p.then(function () { return readFile(f).then(shrink).then(function (d) { var nf = figure(d, ''); insertBlock(nf); lastFig = nf; }); });
    }, Promise.resolve()).then(function () {      // 방금 넣은 사진을 골라 둠 → 바로 정렬 단추를 쓸 수 있음
      if (lastFig && ed.contains(lastFig)) { unselect(lastFig); lastFig.classList.add('sel'); figTools(lastFig); }
    }).catch(function (err) { alert(err.message); });
  });
  $('#docxFile').addEventListener('change', function () {
    var f = this.files[0]; this.value = '';
    if (!f) return;
    if (!window.mammoth) { alert('워드 변환 도구를 불러오지 못했습니다. 잠시 뒤 다시 해 주세요.'); return; }
    if (ed.textContent.trim() && !confirm('지금 본문 뒤에 워드 내용을 붙일까요?')) return;
    f.arrayBuffer().then(function (buf) {
      return window.mammoth.convertToHtml({ arrayBuffer: buf }, {
        styleMap: ['p[style-name=\'Heading 1\'] => h3:fresh', 'p[style-name=\'Heading 2\'] => h3:fresh', 'p[style-name=\'Heading 3\'] => h3:fresh']
      });
    }).then(function (res) {
      var box = document.createElement('div'); box.innerHTML = res.value;
      // 워드 안 사진: 문단 안에 있으면 사진 칸으로 꺼냄
      return Promise.all($$('img', box).map(function (img) {
        return shrink(img.src).then(function (d) {
          var fig = figure(d, ''), blk = img;
          while (blk.parentNode !== box) blk = blk.parentNode;
          box.insertBefore(fig, blk); img.remove();
          if (!blk.textContent.trim() && !blk.querySelector('img')) blk.remove();
        });
      })).then(function () {
        while (box.firstChild) ed.appendChild(box.firstChild);
        prepEditor(); write.dirty = true;
        toast('워드 내용을 넣었습니다. 제목·부제로 쓸 줄은 본문에서 지우고 위 칸에 옮겨 주세요.', 6000);
      });
    }).catch(function () { alert('워드 파일을 읽지 못했습니다.'); });
  });

  // 보낼 본문 만들기: 새 사진(data:)은 __IMG_n__ 으로 바꾸고 따로 담음
  function collect() {
    var box = ed.cloneNode(true), images = {}, n = 0;
    $$('.fig-tools', box).forEach(function (b) { b.remove(); });
    $$('[contenteditable]', box).forEach(function (el) { el.removeAttribute('contenteditable'); });
    $$('figure', box).forEach(function (f) {
      f.classList.remove('sel'); if (!f.className) f.removeAttribute('class');
      var img = f.querySelector('img'), cap = f.querySelector('figcaption');
      if (img) img.setAttribute('alt', cap ? cap.textContent.trim() : '');
      if (cap && !cap.textContent.trim()) cap.innerHTML = '';
    });
    $$('img', box).forEach(function (img) {
      var s = img.getAttribute('src') || '';
      if (s.indexOf('data:') === 0) { n++; images[n] = s; img.setAttribute('src', '__IMG_' + n + '__'); img.removeAttribute('width'); img.removeAttribute('height'); }
    });
    return { html: box.innerHTML, images: images };
  }

  $('#writeForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var msg = $('#writeMsg'); msg.className = 'msg'; msg.textContent = '';
    var board = $('#wBoard').value, title = $('#wTitle').value.trim(), who = $('#wReporter').value.trim();
    if (!board) { msg.textContent = '게시판을 골라 주세요.'; return; }
    var sub = (SUBS[board] && $('#wSub').value) || '';
    if (SUBS[board] && !sub) { msg.textContent = '소분류를 골라 주세요.'; return; }
    if (!ed.textContent.trim() && !$('img, iframe', ed)) { msg.textContent = '본문이 비어 있습니다.'; return; }
    var body = collect();
    var job = {
      action: write.id ? 'edit' : 'create', board: board, sub: sub, reporter: who, title: title,
      subs: $('#wSubs').value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean),
      html: body.html, images: body.images
    };
    if (write.id) job.id = write.id;
    if (!confirm(write.id ? '수정한 내용을 올릴까요?' : '이 기사를 바로 공개할까요?')) return;
    var btn = $('#writeSubmit'); btn.disabled = true; msg.textContent = '보내는 중…'; msg.className = 'msg ok';
    localStorage.setItem('nt-admin-reporter', who);
    submitJob(job, '기사 ' + (write.id ? '수정 · ' + write.id + ' ' : '등록 · ' + BNAME[board] + (sub ? '>' + sub : '') + ' ') + title.slice(0, 60))
      .then(function () {
        btn.disabled = false; write.dirty = false;
        toast(write.id ? '수정을 접수했습니다. 약 5분 뒤 사이트에 반영됩니다.' : '기사를 접수했습니다. 약 5분 뒤 사이트에 올라갑니다.', 5000);
        resetWrite(); tab('status');
      })
      .catch(function (err) { btn.disabled = false; msg.className = 'msg'; msg.textContent = err.message; });
  });

  /* ---------- 댓글 ---------- */
  var cmt = { loaded: false, last: 0 };
  function fmt(iso) {
    var d = new Date(iso); if (isNaN(d)) return iso || '';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function loadComments(first) {
    var art = $('#cmtArticle').value.trim();
    if (first) { cmt.last = 0; $('#cmtBody').innerHTML = '<tr><td colspan="5" style="text-align:center;color:#999;padding:30px">불러오는 중…</td></tr>'; }
    call('GET', '/api/admin/comments?' + (art ? 'article=' + encodeURIComponent(art) + '&' : '') + (cmt.last ? 'before=' + cmt.last : '')).then(function (d) {
      cmt.loaded = true;
      var rows = d.comments.map(function (c) {
        var a = list.map && list.map[c.article];
        return '<tr data-id="' + c.id + '"' + (c.deleted ? ' class="off"' : '') + '><td>' + fmt(c.created) + '</td>' +
          '<td><a href="/news/' + esc(c.article) + '.html#comments" target="_blank" rel="noopener">' + esc(a ? a.title : c.article + '번 기사') + '</a></td>' +
          '<td>' + esc(c.name || '-') + '<div class="cmt-sub">' + esc(c.ip || '') + '</div></td>' +
          '<td><div class="cmt-body">' + (c.deleted ? '(삭제된 댓글 — 답글이 남아 있음)' : esc(c.body)) + '</div>' +
          '<div class="cmt-sub">' + (c.parent ? '답글 · ' : '') + '추천 ' + c.up + ' · 비추천 ' + c.down + '</div></td>' +
          '<td>' + (c.deleted ? '' : '<button class="btn btn-red btn-sm" data-del>삭제</button>') + '</td></tr>';
      }).join('');
      if (first) $('#cmtBody').innerHTML = rows || '<tr><td colspan="5" style="text-align:center;color:#999;padding:30px">댓글이 없습니다.</td></tr>';
      else $('#cmtBody').insertAdjacentHTML('beforeend', rows);
      if (d.comments.length) cmt.last = d.comments[d.comments.length - 1].id;
      $('#cmtMore').hidden = d.comments.length < 50;
    }).catch(function (err) { $('#cmtBody').innerHTML = '<tr><td colspan="5" style="text-align:center;color:#c62828;padding:30px">' + esc(err.message) + '</td></tr>'; });
  }
  $('#cmtReload').addEventListener('click', function () { loadComments(true); });
  $('#cmtArticle').addEventListener('keydown', function (e) { if (e.key === 'Enter') loadComments(true); });
  $('#cmtMore').addEventListener('click', function () { loadComments(false); });
  $('#cmtBody').addEventListener('click', function (e) {
    var b = e.target.closest('[data-del]'); if (!b) return;
    var tr = b.closest('tr');
    if (!confirm('이 댓글을 삭제할까요?')) return;
    b.disabled = true;
    call('POST', '/api/admin/comments/' + tr.dataset.id + '/delete', {}).then(function () {
      tr.classList.add('off'); b.remove(); toast('댓글을 삭제했습니다. (사이트에 바로 반영)');
    }).catch(function (err) { b.disabled = false; alert(err.message); });
  });

  /* ---------- 처리 상황 ---------- */
  var JOB_WF = '관리자 화면 작업 반영', PAGES_WF = 'pages build and deployment';
  function stText(r) {
    if (r.status !== 'completed') return r.status === 'queued' || r.status === 'waiting' || r.status === 'pending' ? '⏳ 대기' : '🔄 진행 중';
    return r.conclusion === 'success' ? '✅ 완료' : r.conclusion === 'cancelled' ? '⏭ 건너뜀(다음 반영에 포함)' : '❌ 실패';
  }
  function loadStatus(quiet) {
    if (!token()) return;
    call('GET', '/api/admin/status').then(function (d) {
      var q = d.queue.length, badge = $('#queueBadge');
      badge.hidden = !q; badge.textContent = q;
      // 처리가 끝나 사이트에 반영됐으면 '반영 중' 표시 정리
      var runs = d.runs || [];
      var lastDeploy = runs.filter(function (r) { return r.name === PAGES_WF && r.status === 'completed' && r.conclusion === 'success'; })[0];
      if (!q && lastDeploy) {
        var p = pending().filter(function (x) { return x.at > Date.parse(lastDeploy.created) - 60000; });
        if (p.length !== pending().length) { localStorage.setItem(PENDING_KEY, JSON.stringify(p)); if (!p.length) loadList(); else renderList(); }
      }
      if (quiet && $('[data-panel="status"]').hidden) return;
      // 무엇을 올리는지: 그 반영을 일으킨 저장 기록의 첫 줄로 알려 줌
      var what = function (r) {
        var m = r.name === PAGES_WF ? (r.msg || '') : (r.title || '');
        if (/^관리자 접수:\s*/.test(m)) return m.replace(/^관리자 접수:\s*/, '') + (r.name === PAGES_WF ? ' (접수)' : '');
        if (/^관리자:\s*/.test(m)) return m.replace(/^관리자:\s*/, '');
        if (r.name === PAGES_WF) return m ? '사이트 고침 · ' + m : '사이트에 올리기';
        return m;
      };
      var item = function (r) { return '<li><time>' + fmt(r.created) + '</time><span class="t">' + esc(what(r)) + '</span><span>' + stText(r) + '</span></li>'; };
      var jobs = runs.filter(function (r) { return r.name === JOB_WF; }).slice(0, 8);
      var deploys = runs.filter(function (r) { return r.name === PAGES_WF; }).slice(0, 5);
      $('#statusBox').innerHTML =
        '<div class="st-card"><h3>접수 대기 ' + q + '건</h3><p class="hint" style="margin:0">' + (q ? '곧 처리됩니다.' : '대기 중인 일이 없습니다.') + '</p></div>' +
        (d.runs ? '<div class="st-card"><h3>처리 (기사 만들기·고치기)</h3><ul class="st-list">' + (jobs.map(item).join('') || '<li>기록 없음</li>') + '</ul></div>' +
          '<div class="st-card"><h3>사이트 반영</h3><ul class="st-list">' + (deploys.map(item).join('') || '<li>기록 없음</li>') + '</ul></div>'
          : '<div class="st-card"><p class="hint" style="margin:0">처리 기록을 읽을 수 없습니다. (GitHub 토큰에 Actions 읽기 권한이 없음)</p></div>');
    }).catch(function (err) { if (!quiet) $('#statusBox').innerHTML = '<div class="st-card msg">' + esc(err.message) + '</div>'; });
  }

  showApp();
})();
