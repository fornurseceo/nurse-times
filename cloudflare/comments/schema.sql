-- 간호사타임즈 댓글 저장소 (Cloudflare D1)
-- 처음 한 번: npx wrangler d1 execute nursetimes-comments --remote --file=schema.sql
CREATE TABLE IF NOT EXISTS comments (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  article  TEXT    NOT NULL,            -- 기사 번호
  parent   INTEGER,                     -- 답글이면 원 댓글 번호
  name     TEXT    NOT NULL,            -- 작성자 (화면에는 일부 가려서 보임)
  pw       TEXT    NOT NULL,            -- 비밀번호 (원래 글자는 저장 안 함, 암호화한 값만)
  body     TEXT    NOT NULL,
  ip       TEXT    NOT NULL,            -- 작성자 IP (화면에는 일부 가려서 보임)
  created  TEXT    NOT NULL,            -- 작성 시각 (UTC)
  up       INTEGER NOT NULL DEFAULT 0,  -- 추천
  down     INTEGER NOT NULL DEFAULT 0,  -- 비추천
  deleted  INTEGER NOT NULL DEFAULT 0   -- 답글이 남아 있어 "삭제된 댓글"로 둔 것
);
CREATE INDEX IF NOT EXISTS idx_comments_article ON comments (article, id);
CREATE INDEX IF NOT EXISTS idx_comments_ip ON comments (ip, id);
CREATE TABLE IF NOT EXISTS votes (
  comment INTEGER NOT NULL,
  voter   TEXT    NOT NULL,             -- IP 를 다시 알아볼 수 없게 바꾼 값
  kind    TEXT    NOT NULL,
  PRIMARY KEY (comment, voter)
);
