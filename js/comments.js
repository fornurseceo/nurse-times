/* 간호사타임즈 기사 댓글 (비회원)
 *  <section class="cmt" id="comments" data-article="기사번호"></section> 안을 채움
 *  서버: js/config.js 의 commentsApi (Cloudflare Workers, cloudflare/comments/worker.js)
 *  서버 주소가 비어 있으면 "미리보기" — 이 브라우저(localStorage)에만 저장됨 */
(function () {
  var box = document.querySelector('.cmt[data-article]');
  if (!box) return;
  var CFG = window.NT_CONFIG || {};
  var API = (CFG.commentsApi || '').replace(/\/+$/, '');
  var ARTICLE = box.dataset.article;
  var NOTICE = '건전한 소통과 올바른 댓글 문화 조성을 위해 작성자명과 IP 주소가 수집·보관됩니다. 욕설, 비방, 인신공격, 허위사실 유포, 개인정보 노출 및 광고성 댓글은 사전 통보 없이 삭제되거나 작성이 제한될 수 있으며 이용약관 및 관련법률에 의해 제재될 수 있습니다.';
  var MAX = 1000;
  var sitekey = CFG.turnstileSiteKey || '';

  /* ---------- 서버 (진짜 / 미리보기) ---------- */
  var server = API ? {
    list: function () { return call('GET', '/api/comments?article=' + encodeURIComponent(ARTICLE)); },
    create: function (d) { d.article = ARTICLE; return call('POST', '/api/comments', d); },
    remove: function (id, pw) { return call('POST', '/api/comments/' + id + '/delete', { password: pw }); },
    vote: function (id, kind) { return call('POST', '/api/comments/' + id + '/vote', { kind: kind }); }
  } : demoServer();

  function call(method, path, body) {
    return fetch(API + path, {
      method: method, headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(d.error || '잠시 후 다시 시도해 주세요.');
        return d;
      });
    });
  }

  function demoServer() {
    var KEY = 'nt-cmt-' + ARTICLE, VKEY = 'nt-cmt-votes';
    function load() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
    function save(a) { localStorage.setItem(KEY, JSON.stringify(a)); }
    function hash(s) {
      if (window.crypto && crypto.subtle) return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (h) {
        return Array.prototype.map.call(new Uint8Array(h), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
      });
      return Promise.resolve('x' + s.length + s.split('').reverse().join(''));
    }
    function mask(n) { var s = Array.from(n); return s.length <= 1 ? '*' : s[0] + '*'.repeat(Math.min(s.length - 1, 4)); }
    function fail(m) { return Promise.reject(new Error(m)); }
    return {
      list: function () {
        return Promise.resolve({ comments: load().map(function (c) {
          return { id: c.id, parent: c.parent, created: c.created, up: c.up, down: c.down, deleted: c.deleted,
            name: c.deleted ? '' : mask(c.name), ip: c.deleted ? '' : '127.0.*.*', body: c.deleted ? '' : c.body };
        }) });
      },
      create: function (d) {
        var a = load();
        if (d.parent && !a.some(function (c) { return c.id === d.parent && !c.parent && !c.deleted; })) return fail('답글을 달 수 없는 댓글입니다.');
        return hash(d.password).then(function (h) {
          a.push({ id: a.reduce(function (m, c) { return Math.max(m, c.id); }, 0) + 1, parent: d.parent || null, name: d.name, pw: h,
            body: d.body, created: new Date().toISOString(), up: 0, down: 0, deleted: false });
          save(a); return { ok: true };
        });
      },
      remove: function (id, pw) {
        var a = load(), c = a.filter(function (x) { return x.id === id; })[0];
        if (!c || c.deleted) return fail('이미 없는 댓글입니다.');
        return hash(pw).then(function (h) {
          if (h !== c.pw) throw new Error('비밀번호가 맞지 않습니다.');
          var kids = a.some(function (x) { return x.parent === id && !x.deleted; });
          if (kids) { c.deleted = true; c.body = ''; c.name = ''; }
          else {
            a = a.filter(function (x) { return x.id !== id; });
            if (c.parent) a = a.filter(function (x) { return !(x.id === c.parent && x.deleted && !a.some(function (y) { return y.parent === x.id; })); });
          }
          save(a); return { ok: true };
        });
      },
      vote: function (id, kind) {
        var v = {}; try { v = JSON.parse(localStorage.getItem(VKEY)) || {}; } catch (e) {}
        var k = ARTICLE + ':' + id;
        if (v[k]) return fail('이미 참여하셨습니다.');
        var a = load(), c = a.filter(function (x) { return x.id === id; })[0];
        if (!c) return fail('없는 댓글입니다.');
        c[kind] += 1; v[k] = kind; save(a); localStorage.setItem(VKEY, JSON.stringify(v));
        return Promise.resolve({ ok: true, up: c.up, down: c.down });
      }
    };
  }

  /* ---------- 그리기 ---------- */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  var ICON = {
    up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11v9H4v-9zM7 11l4-7c1.4 0 2.4 1.2 2.1 2.6L12.5 10H18a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 16.8 20H7"/></svg>',
    down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 13V4H4v9zM7 13l4 7c1.4 0 2.4-1.2 2.1-2.6L12.5 14H18a2 2 0 0 0 2-2.3l-1.2-6A2 2 0 0 0 16.8 4H7"/></svg>'
  };

  box.innerHTML = '';
  var head = el('h2', 'sec-title', '댓글 ');
  head.id = 'cmtTitle';
  var count = el('span', 'cmt-count', '0');
  head.appendChild(count);
  box.setAttribute('aria-labelledby', 'cmtTitle');
  box.appendChild(head);
  if (!API) box.appendChild(el('p', 'cmt-demo', '미리보기 화면이에요. 여기서 쓴 댓글은 이 브라우저에만 저장되고 다른 사람에게는 보이지 않아요.'));
  box.appendChild(writeForm(null));
  var listEl = el('ul', 'cmt-list');
  box.appendChild(listEl);
  var empty = el('p', 'cmt-empty', '첫 댓글을 남겨 주세요.');
  box.appendChild(empty);

  function writeForm(parent) {
    var f = el('form', 'cmt-form' + (parent ? ' cmt-form--reply' : ''));
    f.noValidate = true;
    var uid = 'c' + Math.random().toString(36).slice(2, 8);
    f.innerHTML =
      (parent ? '' : '<p class="cmt-notice"></p>') +
      '<div class="cmt-who">' +
        '<label class="sr-only" for="' + uid + 'n">작성자</label><input id="' + uid + 'n" name="name" maxlength="20" placeholder="작성자" autocomplete="nickname" required>' +
        '<label class="sr-only" for="' + uid + 'p">비밀번호</label><input id="' + uid + 'p" name="password" type="password" maxlength="30" placeholder="비밀번호 (삭제할 때 필요)" autocomplete="new-password" required>' +
      '</div>' +
      '<label class="sr-only" for="' + uid + 'b">' + (parent ? '답글 내용' : '댓글 내용') + '</label>' +
      '<textarea id="' + uid + 'b" name="body" maxlength="' + MAX + '" rows="' + (parent ? 3 : 4) + '" placeholder="' + (parent ? '답글을 입력하세요' : '댓글을 입력하세요') + '" required></textarea>' +
      '<div class="cmt-foot">' +
        '<span class="cmt-len" aria-live="polite">0 / ' + MAX + '</span>' +
        '<div class="cmt-bot"></div>' +
        (parent ? '<button type="button" class="cmt-btn cmt-btn--ghost" data-cancel>취소</button>' : '') +
        '<button type="submit" class="cmt-btn">' + (parent ? '답글 등록' : '댓글 등록') + '</button>' +
      '</div>' +
      '<p class="cmt-msg" role="alert"></p>';
    if (!parent) f.querySelector('.cmt-notice').textContent = NOTICE;
    var ta = f.elements.body, len = f.querySelector('.cmt-len'), msg = f.querySelector('.cmt-msg');
    ta.addEventListener('input', function () { len.textContent = ta.value.length + ' / ' + MAX; });
    var bot = f.querySelector('.cmt-bot');
    if (sitekey) turnstile(bot);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var d = { name: f.elements.name.value.trim(), password: f.elements.password.value, body: ta.value.trim(), parent: parent };
      var bad = !d.name ? [f.elements.name, '작성자를 입력해 주세요.'] : d.password.length < 4 ? [f.elements.password, '비밀번호는 4자 이상 입력해 주세요.'] : !d.body ? [ta, '내용을 입력해 주세요.'] : null;
      if (bad) { msg.textContent = bad[1]; bad[0].focus(); return; }
      var t = f.querySelector('[name="cf-turnstile-response"]');
      if (sitekey) { d.token = t ? t.value : ''; if (!d.token) { msg.textContent = '자동 등록 방지 확인을 기다려 주세요.'; return; } }
      var btn = f.querySelector('[type=submit]');
      btn.disabled = true; msg.textContent = '';
      server.create(d).then(function () {
        if (parent) f.remove(); else { f.reset(); len.textContent = '0 / ' + MAX; }
        return load();
      }).catch(function (err) { msg.textContent = err.message; })
        .then(function () { btn.disabled = false; if (sitekey && window.turnstile) try { window.turnstile.reset(bot.dataset.wid); } catch (e) {} });
    });
    var cancel = f.querySelector('[data-cancel]');
    if (cancel) cancel.addEventListener('click', function () { f.remove(); });
    return f;
  }

  function turnstile(target) {
    function go() { target.dataset.wid = window.turnstile.render(target, { sitekey: sitekey }); }
    if (window.turnstile) return go();
    var q = window.__ntTs = window.__ntTs || [];
    q.push(go);
    if (q.length > 1) return;
    var s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = function () { q.forEach(function (fn) { fn(); }); };
    document.head.appendChild(s);
  }

  function when(iso) {          // 한국 시간 2026.12.04 15:30
    var d = new Date(new Date(iso).getTime() + 9 * 36e5);
    function p(n) { return ('0' + n).slice(-2); }
    return d.getUTCFullYear() + '.' + p(d.getUTCMonth() + 1) + '.' + p(d.getUTCDate()) + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
  }

  function item(c, kids) {
    var li = el('li', 'cmt-item' + (c.parent ? ' cmt-item--reply' : ''));
    li.id = 'cmt-' + c.id;
    if (c.deleted) {
      li.appendChild(el('p', 'cmt-gone', '삭제된 댓글입니다.'));
    } else {
      var meta = el('div', 'cmt-meta');
      meta.appendChild(el('b', 'cmt-name', c.name));
      meta.appendChild(el('span', 'cmt-ip', '(' + c.ip + ')'));
      var t = el('time', 'cmt-time', when(c.created));
      t.dateTime = c.created;
      meta.appendChild(t);
      li.appendChild(meta);
      li.appendChild(el('p', 'cmt-body', c.body));
      var act = el('div', 'cmt-act');
      if (!c.parent) act.appendChild(btn('답글', 'reply'));
      var up = btn('', 'up'), down = btn('', 'down');
      up.innerHTML = ICON.up + '<span>추천 <b>' + c.up + '</b></span>';
      down.innerHTML = ICON.down + '<span>비추천 <b>' + c.down + '</b></span>';
      act.appendChild(up); act.appendChild(down);
      act.appendChild(btn('삭제', 'del'));
      li.appendChild(act);
      var note = el('p', 'cmt-msg');
      note.setAttribute('role', 'status');
      li.appendChild(note);

      act.addEventListener('click', function (e) {
        var b = e.target.closest('button');
        if (!b) return;
        var k = b.dataset.act;
        note.textContent = '';
        if (k === 'up' || k === 'down') {
          b.disabled = true;
          server.vote(c.id, k).then(function (r) {
            up.querySelector('b').textContent = r.up; down.querySelector('b').textContent = r.down;
            b.classList.add('is-on');
          }).catch(function (err) { note.textContent = err.message; }).then(function () { b.disabled = false; });
        } else if (k === 'reply') {
          var open = li.querySelector(':scope > .cmt-form--reply');
          if (open) { open.remove(); return; }
          var f = writeForm(c.id);
          li.insertBefore(f, note.nextSibling);
          f.elements.name.focus();
        } else if (k === 'del') {
          var openDel = li.querySelector(':scope > .cmt-del');
          if (openDel) { openDel.remove(); return; }
          li.insertBefore(delForm(c.id), note.nextSibling);
        }
      });
    }
    if (kids && kids.length) {
      var ul = el('ul', 'cmt-replies');
      kids.forEach(function (k) { ul.appendChild(item(k)); });
      li.appendChild(ul);
    }
    return li;
  }

  function btn(text, act) {
    var b = el('button', 'cmt-act-btn cmt-act-btn--' + act, text);
    b.type = 'button'; b.dataset.act = act;
    return b;
  }

  function delForm(id) {
    var f = el('form', 'cmt-del');
    var uid = 'd' + id;
    f.innerHTML = '<label for="' + uid + '">댓글을 쓸 때 정한 비밀번호</label>' +
      '<input id="' + uid + '" type="password" name="pw" maxlength="30" autocomplete="current-password" required>' +
      '<button type="submit" class="cmt-btn">삭제</button><button type="button" class="cmt-btn cmt-btn--ghost">취소</button>' +
      '<p class="cmt-msg" role="alert"></p>';
    var msg = f.querySelector('.cmt-msg');
    f.querySelector('[type=button]').addEventListener('click', function () { f.remove(); });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var pw = f.elements.pw.value;
      if (!pw) { msg.textContent = '비밀번호를 입력해 주세요.'; return; }
      server.remove(id, pw).then(load).catch(function (err) { msg.textContent = err.message; });
    });
    setTimeout(function () { f.elements.pw.focus(); }, 0);
    return f;
  }

  function load() {
    return server.list().then(function (d) {
      var all = d.comments || [];
      var tops = all.filter(function (c) { return !c.parent; }).reverse();      // 새 댓글이 위로
      listEl.innerHTML = '';
      tops.forEach(function (c) {
        listEl.appendChild(item(c, all.filter(function (k) { return k.parent === c.id; })));   // 답글은 쓴 순서대로
      });
      var n = all.filter(function (c) { return !c.deleted; }).length;
      count.textContent = n;
      empty.hidden = !!tops.length;
    }).catch(function () {
      empty.hidden = false;
      empty.textContent = '댓글을 불러오지 못했어요. 잠시 후 다시 열어 주세요.';
    });
  }
  load();
})();
