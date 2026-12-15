# 널싱튜브 자동 등록

- 매일 한국 시간 0시에 `.github/workflows/nursingtube.yml` 이 돌며 `nursingtube.py` 를 실행합니다.
- 채널 목록: `channels.json` (구글 시트 '간호사유튜브 리스트업'과 같은 내용). 채널을 더하거나 뺄 때 이 파일을 고칩니다.
  - name: 유튜브 채널 이름, label: 기사 제목 [ ] 안과 목록에 쓰는 이름, url: 채널 주소, channel_id: UC 로 시작하는 채널 번호
- 규칙: 최근 3개월 안의 일반 영상만(쇼츠·라이브 제외), 이미 올린 영상 제외, 하루 한 편, 없으면 안 올림.
  최근 3일 동안 올린 채널은 되도록 피해서 여러 채널이 고르게 올라갑니다.
- 직접 한 번 돌리기: 깃허브 → Actions → '널싱튜브 하루 한 편' → Run workflow
- 시험(기사 안 만듦): `python3 .github/nursingtube/nursingtube.py --dry`
