/* 간호사타임즈 사이트 설정 — 넘겨받은 뒤 이 파일 한 곳만 고치면 됨 (인수인계.md 참고)
 *  commentsApi      : 댓글 서버 주소 (Cloudflare Workers). 비워 두면 "미리보기"로 이 브라우저에만 저장
 *  turnstileSiteKey : Cloudflare Turnstile 사이트 키 (자동 등록 방지, 선택)
 *  web3formsKey     : 기사제보 메일 받을 Web3Forms 키. 비워 두면 보내기 대신 안내만 */
window.NT_CONFIG = {
  commentsApi: 'https://nursetimes-comments.fornurse2008.workers.dev',
  turnstileSiteKey: '',
  web3formsKey: 'b446bdf9-d4fe-467c-b6b2-3988a824026a'
};
