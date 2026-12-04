/* 기사제보 보내기 — Web3Forms (무료, 받는 메일은 Web3Forms 키를 만들 때 넣은 주소)
 *  키는 js/config.js 의 web3formsKey. 비어 있으면 보내지 않고 안내만 보여 줌 */
(function () {
  var f = document.getElementById('reportForm');
  if (!f) return;
  var KEY = (window.NT_CONFIG || {}).web3formsKey || '';
  var msg = f.querySelector('.report-msg');
  var btn = f.querySelector('[type=submit]');

  function say(text, ok) { msg.textContent = text; msg.className = 'report-msg ' + (ok ? 'is-ok' : 'is-err'); }

  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var need = [['useagree', '개인정보 수집·이용에 동의해 주세요.'], ['name', '이름을 입력해 주세요.'], ['email', '이메일을 입력해 주세요.'],
      ['tel', '연락처를 입력해 주세요.'], ['title', '제목을 입력해 주세요.'], ['maintext', '내용을 입력해 주세요.']];
    for (var i = 0; i < need.length; i++) {
      var el = f.elements[need[i][0]];
      if (el.type === 'checkbox' ? !el.checked : !el.value.trim()) { say(need[i][1]); el.focus(); return; }
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.elements.email.value.trim())) { say('이메일 주소를 다시 확인해 주세요.'); f.elements.email.focus(); return; }
    if (f.elements.botcheck.checked) return;
    if (!KEY) { say('미리보기 화면이라 실제로 보내지는 않았어요. 사이트를 넘겨받은 뒤 Web3Forms 키를 넣으면 메일로 받아요.', true); return; }

    var d = {
      access_key: KEY,
      subject: '[간호사타임즈 기사제보] ' + f.elements.title.value.trim(),
      from_name: '간호사타임즈 기사제보',
      replyto: f.elements.email.value.trim(),
      '이름': f.elements.name.value.trim(),
      '이메일': f.elements.email.value.trim(),
      '연락처': f.elements.tel.value.trim(),
      '회사명': f.elements.company.value.trim() || '-',
      '제목': f.elements.title.value.trim(),
      '내용': f.elements.maintext.value.trim(),
      '개인정보 동의': '동의함'
    };
    btn.disabled = true; say('보내는 중이에요…', true);
    fetch('https://api.web3forms.com/submit', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(d)
    }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r.success) throw new Error();
      f.reset(); say('제보가 접수됐어요. 검토 후 연락드릴게요.', true);
    }).catch(function () {
      say('보내지 못했어요. 잠시 후 다시 시도하거나 이메일로 보내 주세요.');
    }).then(function () { btn.disabled = false; });
  });
})();
