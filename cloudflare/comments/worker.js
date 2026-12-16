// 간호사타임즈 비회원 댓글 서버 (Cloudflare Workers + D1, 무료 요금제로 충분)
//  - 회원가입 없이: 작성자 · 비밀번호 · 내용
//  - 화면에 보이는 것: 이름 일부 가림, 작성 날짜·시간, IP 일부 가림 (원래 이름·IP 는 서버 밖으로 안 나감)
//  - 비밀번호를 아는 사람만 삭제 (관리자 비밀번호로는 모든 댓글 삭제 가능)
//  - 추천 / 비추천 (같은 IP 는 댓글 하나에 한 번), 대댓글(답글) 한 단계
//  - 봇 막기: Cloudflare Turnstile(무료) + 같은 IP 연속 작성 제한
// 설치 방법은 저장소 맨 위 인수인계.md 의 "1. 댓글 서버"
//
// 주소
//   GET  /api/comments?article=기사번호          댓글 목록
//   POST /api/comments                            { article, parent, name, password, body, token }
//   POST /api/comments/{id}/delete               { password }
//   POST /api/comments/{id}/vote                 { kind: "up" | "down" }
//   POST /api/hit                                 { a: "기사번호" 또는 "" }  방문·조회 1건 세기 (사이트 모든 쪽에서 자동)
//   GET  /api/stats?day=YYYY-MM-DD               그날 방문자 수·쪽 조회 수·기사 조회수 상위 20 (한국 날짜, 개인정보 없음)
//        표(hits, visitors)는 처음 부를 때 저절로 만들어짐. 방문자는 IP를 날마다 바뀌는 암호값으로만 세고 40일 뒤 지움
//
// 관리자 화면(/admin/)용 — 관리자 비밀번호(ADMIN_PASSWORD)로 로그인한 뒤에만
//   POST /api/admin/login                         { password } → 12시간짜리 출입증(token)
//   GET  /api/admin/comments?before=번호          최근 댓글 50개 (이름·IP 전체)
//   POST /api/admin/comments/{id}/delete          댓글 삭제
//   POST /api/admin/jobs?label=설명               기사 등록·수정·미공개·삭제 접수
//        → GitHub 저장소 admin-queue/ 에 파일로 넣으면 GitHub Actions(admin-jobs.yml)가 사이트에 반영
//   GET  /api/admin/status                        접수 대기·처리 상황
// 필요한 설정: GITHUB_TOKEN (Secret, 저장소 Contents 읽기·쓰기 + Actions 읽기), GITHUB_REPO (예: fornurseceo/nurse-times)

const LIMIT = { name: 20, password: 30, body: 1000 };
const WAIT_SEC = 15;            // 같은 IP 는 15초에 한 번만 작성

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      const url = new URL(req.url);
      const ip = req.headers.get("CF-Connecting-IP") || "0.0.0.0";
      if (url.pathname.startsWith("/api/admin/")) {
        if (!cors["Access-Control-Allow-Origin"]) return json({ error: "허용되지 않은 사이트입니다." }, 403, cors);
        return await admin(req, env, url, ip, cors);
      }
      if (url.pathname === "/api/hit" && req.method === "POST") return await hit(req, env, ip, cors);
      if (url.pathname === "/api/stats" && req.method === "GET") return json(await stats(env, url.searchParams.get("day")), 200, cors);
      const m = url.pathname.match(/^\/api\/comments(?:\/(\d+)\/(delete|vote))?\/?$/);
      if (!m) return json({ error: "없는 주소입니다." }, 404, cors);
      if (!cors["Access-Control-Allow-Origin"] && req.headers.get("Origin")) return json({ error: "허용되지 않은 사이트입니다." }, 403, cors);

      if (req.method === "GET" && !m[1]) return json(await list(env, url.searchParams.get("article")), 200, cors);
      if (req.method !== "POST") return json({ error: "잘못된 요청입니다." }, 405, cors);
      const data = await req.json().catch(() => ({}));
      if (!m[1]) return await create(env, data, ip, cors);
      if (m[2] === "delete") return await remove(env, Number(m[1]), data, cors);
      return await vote(env, Number(m[1]), data, ip, cors);
    } catch (e) {
      console.log(String(e && e.stack || e));
      return json({ error: "잠시 후 다시 시도해 주세요." + (String(e).includes("GitHub") ? " (GitHub 연결 문제: 토큰 설정을 확인해 주세요)" : "") }, 500, cors);
    }
  },
};

// ---------- 방문·조회수 ----------
let statsReady = false;
async function statsTables(env) {
  if (statsReady) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS hits (day TEXT NOT NULL, article TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, article))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS visitors (day TEXT NOT NULL, h TEXT NOT NULL, PRIMARY KEY (day, h))"),
  ]);
  statsReady = true;
}
function kstDay(d) { return new Date((d || Date.now()) + 9 * 3600 * 1000).toISOString().slice(0, 10); }

async function hit(req, env, ip, cors) {
  const ua = req.headers.get("User-Agent") || "";
  if (!cors["Access-Control-Allow-Origin"] || /bot|crawl|spider|slurp|preview|headless|lighthouse/i.test(ua)) return new Response(null, { status: 204, headers: cors });
  const d = await req.json().catch(() => ({}));
  const a = /^\d{1,7}$/.test(String(d.a || "")) ? String(d.a) : "";
  const day = kstDay();
  await statsTables(env);
  const h = (await sha256(day + "|" + ip + "|" + ua + "|" + (env.VOTE_SALT || "nurse-times"))).slice(0, 24);
  const q = [
    env.DB.prepare("INSERT INTO hits (day, article, n) VALUES (?, ?, 1) ON CONFLICT(day, article) DO UPDATE SET n = n + 1").bind(day, a),
    env.DB.prepare("INSERT OR IGNORE INTO visitors (day, h) VALUES (?, ?)").bind(day, h),
  ];
  if (Math.random() < 0.01) q.push(env.DB.prepare("DELETE FROM visitors WHERE day < ?").bind(kstDay(Date.now() - 40 * 86400 * 1000)));
  await env.DB.batch(q);
  return new Response(null, { status: 204, headers: cors });
}

async function stats(env, day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || "")) day = kstDay();
  await statsTables(env);
  const v = await env.DB.prepare("SELECT COUNT(*) AS n FROM visitors WHERE day = ?").bind(day).first();
  const t = await env.DB.prepare("SELECT COALESCE(SUM(n), 0) AS pv, COALESCE(SUM(CASE WHEN article <> '' THEN n END), 0) AS av FROM hits WHERE day = ?").bind(day).first();
  const { results } = await env.DB.prepare("SELECT article, n FROM hits WHERE day = ? AND article <> '' ORDER BY n DESC, article DESC LIMIT 20").bind(day).all();
  return { day, visitors: v.n, pageviews: t.pv, articleViews: t.av, top: results };
}

// ---------- 목록 ----------
async function list(env, article) {
  if (!validArticle(article)) return { comments: [] };
  const { results } = await env.DB.prepare(
    "SELECT id, parent, name, ip, body, created, up, down, deleted FROM comments WHERE article = ? ORDER BY id"
  ).bind(article).all();
  return {
    comments: results.map((c) => ({
      id: c.id, parent: c.parent, created: c.created, up: c.up, down: c.down, deleted: !!c.deleted,
      name: c.deleted ? "" : maskName(c.name), ip: c.deleted ? "" : maskIp(c.ip), body: c.deleted ? "" : c.body,
    })),
  };
}

// ---------- 작성 ----------
async function create(env, d, ip, cors) {
  const name = String(d.name || "").trim(), pw = String(d.password || ""), body = String(d.body || "").trim();
  const article = String(d.article || ""), parent = d.parent ? Number(d.parent) : null;
  if (!validArticle(article)) return json({ error: "기사 정보가 없습니다." }, 400, cors);
  if (!name || name.length > LIMIT.name) return json({ error: `작성자는 1~${LIMIT.name}자로 써 주세요.` }, 400, cors);
  if (pw.length < 4 || pw.length > LIMIT.password) return json({ error: `비밀번호는 4~${LIMIT.password}자로 써 주세요.` }, 400, cors);
  if (!body || body.length > LIMIT.body) return json({ error: `댓글은 1~${LIMIT.body}자로 써 주세요.` }, 400, cors);

  if (env.TURNSTILE_SECRET) {
    const ok = await checkTurnstile(env.TURNSTILE_SECRET, d.token, ip);
    if (!ok) return json({ error: "자동 등록 방지 확인을 다시 해 주세요." }, 400, cors);
  }
  const last = await env.DB.prepare("SELECT created FROM comments WHERE ip = ? ORDER BY id DESC LIMIT 1").bind(ip).first();
  if (last && Date.now() - Date.parse(last.created) < WAIT_SEC * 1000)
    return json({ error: `댓글은 ${WAIT_SEC}초에 한 번 쓸 수 있습니다.` }, 429, cors);
  if (parent) {
    const p = await env.DB.prepare("SELECT parent, article, deleted FROM comments WHERE id = ?").bind(parent).first();
    if (!p || p.article !== article || p.parent || p.deleted) return json({ error: "답글을 달 수 없는 댓글입니다." }, 400, cors);
  }
  const hash = await hashPassword(pw);
  await env.DB.prepare("INSERT INTO comments (article, parent, name, pw, body, ip, created) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(article, parent, name, hash, body, ip, new Date().toISOString()).run();
  return json({ ok: true }, 201, cors);
}

// ---------- 삭제 ----------
async function remove(env, id, d, cors, byAdmin) {
  const c = await env.DB.prepare("SELECT pw, parent, deleted FROM comments WHERE id = ?").bind(id).first();
  if (!c || c.deleted) return json({ error: "이미 없는 댓글입니다." }, 404, cors);
  const pw = String(d.password || "");
  const admin = byAdmin || (env.ADMIN_PASSWORD && await same(pw, env.ADMIN_PASSWORD));
  if (!admin && !(await checkPassword(pw, c.pw))) return json({ error: "비밀번호가 맞지 않습니다." }, 403, cors);
  const kids = await env.DB.prepare("SELECT COUNT(*) AS n FROM comments WHERE parent = ? AND deleted = 0").bind(id).first();
  if (kids.n) {   // 답글이 달린 댓글은 "삭제된 댓글입니다" 로 남김 (작성자 정보·내용은 지움)
    await env.DB.prepare("UPDATE comments SET deleted = 1, body = '', name = '', ip = '' WHERE id = ?").bind(id).run();
  } else {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM votes WHERE comment = ?").bind(id),
      env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(id),
    ]);
    if (c.parent)   // 지워진 댓글에 남은 답글이 없으면 그 댓글 자리도 정리
      await env.DB.prepare("DELETE FROM comments WHERE id = ? AND deleted = 1 AND NOT EXISTS (SELECT 1 FROM comments WHERE parent = ?)").bind(c.parent, c.parent).run();
  }
  return json({ ok: true }, 200, cors);
}

// ---------- 추천 / 비추천 ----------
async function vote(env, id, d, ip, cors) {
  const kind = d.kind === "down" ? "down" : d.kind === "up" ? "up" : "";
  if (!kind) return json({ error: "잘못된 요청입니다." }, 400, cors);
  const c = await env.DB.prepare("SELECT deleted FROM comments WHERE id = ?").bind(id).first();
  if (!c || c.deleted) return json({ error: "없는 댓글입니다." }, 404, cors);
  const voter = await sha256(ip + "|" + (env.VOTE_SALT || "nurse-times"));
  const r = await env.DB.prepare("INSERT OR IGNORE INTO votes (comment, voter, kind) VALUES (?, ?, ?)").bind(id, voter, kind).run();
  if (!r.meta.changes) return json({ error: "이미 참여하셨습니다." }, 409, cors);
  await env.DB.prepare(`UPDATE comments SET ${kind} = ${kind} + 1 WHERE id = ?`).bind(id).run();
  const n = await env.DB.prepare("SELECT up, down FROM comments WHERE id = ?").bind(id).first();
  return json({ ok: true, up: n.up, down: n.down }, 200, cors);
}

// ---------- 관리자 ----------
const TOKEN_HOURS = 12;

async function admin(req, env, url, ip, cors) {
  if (!env.ADMIN_PASSWORD) return json({ error: "서버에 관리자 비밀번호(ADMIN_PASSWORD)가 아직 없습니다." }, 500, cors);
  const path = url.pathname.replace(/\/+$/, "");

  if (path === "/api/admin/login" && req.method === "POST") {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_fail (ip TEXT NOT NULL, at INTEGER NOT NULL)").run();
    const since = Date.now() - 15 * 60 * 1000;
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_fail WHERE ip = ? AND at > ?").bind(ip, since).first();
    if (n.n >= 8) return json({ error: "비밀번호를 여러 번 틀렸습니다. 15분 뒤에 다시 해 주세요." }, 429, cors);
    const d = await req.json().catch(() => ({}));
    if (!(await same(String(d.password || ""), env.ADMIN_PASSWORD))) {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO admin_fail (ip, at) VALUES (?, ?)").bind(ip, Date.now()),
        env.DB.prepare("DELETE FROM admin_fail WHERE at < ?").bind(since),
      ]);
      return json({ error: "비밀번호가 맞지 않습니다." }, 403, cors);
    }
    await env.DB.prepare("DELETE FROM admin_fail WHERE ip = ?").bind(ip).run();
    const exp = Date.now() + TOKEN_HOURS * 3600 * 1000;
    return json({ token: exp + "." + (await sign(env, String(exp))), exp }, 200, cors);
  }

  if (!(await checkToken(env, req.headers.get("Authorization")))) return json({ error: "다시 로그인해 주세요.", login: true }, 401, cors);

  if (path === "/api/admin/comments" && req.method === "GET") {
    const before = Number(url.searchParams.get("before")) || 1e15;
    const article = url.searchParams.get("article");
    const q = validArticle(article)
      ? env.DB.prepare("SELECT id, article, parent, name, ip, body, created, up, down, deleted FROM comments WHERE article = ? AND id < ? ORDER BY id DESC LIMIT 50").bind(article, before)
      : env.DB.prepare("SELECT id, article, parent, name, ip, body, created, up, down, deleted FROM comments WHERE id < ? ORDER BY id DESC LIMIT 50").bind(before);
    const { results } = await q.all();
    return json({ comments: results }, 200, cors);
  }
  const dm = path.match(/^\/api\/admin\/comments\/(\d+)\/delete$/);
  if (dm && req.method === "POST") return await remove(env, Number(dm[1]), {}, cors, true);

  if (path === "/api/admin/jobs" && req.method === "POST") {
    if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return json({ error: "서버에 GITHUB_TOKEN / GITHUB_REPO 설정이 아직 없습니다." }, 500, cors);
    // 본문은 관리자 화면이 GitHub 형식({ content, encoding })으로 만들어 보냄 → 여기서는 풀지 않고 그대로 넘김(서버 계산 시간 절약)
    const raw = await req.arrayBuffer();
    if (raw.byteLength > 40 * 1024 * 1024) return json({ error: "사진이 너무 큽니다. 사진 수를 줄여 주세요." }, 413, cors);
    const label = String(url.searchParams.get("label") || "기사").slice(0, 120);
    const blob = await gh(env, "POST", "/git/blobs", raw);
    const name = `admin-queue/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`;
    for (let i = 0; i < 4; i++) {
      const ref = await gh(env, "GET", "/git/ref/heads/main");
      const head = await gh(env, "GET", "/git/commits/" + ref.object.sha);
      const tree = await gh(env, "POST", "/git/trees", { base_tree: head.tree.sha, tree: [{ path: name, mode: "100644", type: "blob", sha: blob.sha }] });
      const commit = await gh(env, "POST", "/git/commits", { message: "관리자 접수: " + label, tree: tree.sha, parents: [ref.object.sha] });
      const r = await gh(env, "PATCH", "/git/refs/heads/main", { sha: commit.sha }, true);
      if (r.ok) return json({ ok: true, file: name }, 200, cors);
    }
    return json({ error: "잠시 후 다시 보내 주세요." }, 503, cors);
  }

  if (path === "/api/admin/status" && req.method === "GET") {
    const q = await gh(env, "GET", "/contents/admin-queue", null, true);
    const queue = q.ok ? (await q.json()).filter((f) => f.name.endsWith(".json")).map((f) => f.name) : [];
    const r = await gh(env, "GET", "/actions/runs?per_page=20", null, true);
    const runs = r.ok ? (await r.json()).workflow_runs.map((w) => ({
      name: w.name, title: w.display_title, msg: String((w.head_commit && w.head_commit.message) || "").split("\n")[0], status: w.status, conclusion: w.conclusion, created: w.created_at, updated: w.updated_at,
    })) : null;
    return json({ queue, runs }, 200, cors);
  }
  return json({ error: "없는 주소입니다." }, 404, cors);
}

async function gh(env, method, path, body, raw) {
  const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
    method,
    headers: {
      Authorization: "Bearer " + env.GITHUB_TOKEN, Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "nursetimes-admin", "Content-Type": "application/json",
    },
    body: body == null ? undefined : body instanceof ArrayBuffer ? body : JSON.stringify(body),
  });
  if (raw) return r;
  if (!r.ok) throw new Error("GitHub " + r.status + " " + (await r.text()).slice(0, 200));
  return r.json();
}

async function hmacKey(env) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode("nt-admin|" + env.ADMIN_PASSWORD), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
async function sign(env, msg) {
  const s = await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(msg));
  return b64e(new Uint8Array(s)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function checkToken(env, h) {
  const m = String(h || "").match(/^Bearer (\d+)\.([\w-]+)$/);
  if (!m || Number(m[1]) < Date.now()) return false;
  return same(m[2], await sign(env, m[1]));
}
async function same(a, b) {      // 길이·내용을 시간차 없이 비교
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

// ---------- 도우미 ----------
function validArticle(a) { return typeof a === "string" && /^[\w-]{1,30}$/.test(a); }

function maskName(n) {             // 홍길동 → 홍**, 김수 → 김*
  const s = [...n];
  return s.length <= 1 ? "*" : s[0] + "*".repeat(Math.min(s.length - 1, 4));
}

function maskIp(ip) {              // 123.45.67.89 → 123.45.*.* / IPv6 → 앞 두 칸만
  if (ip.includes(".")) return ip.split(".").slice(0, 2).join(".") + ".*.*";
  return ip.split(":").slice(0, 2).join(":") + ":*:*";
}

async function hashPassword(pw, saltB64) {     // PBKDF2-SHA256, 댓글마다 다른 소금값
  const salt = saltB64 ? b64d(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256);
  return b64e(salt) + ":" + b64e(new Uint8Array(bits));
}

async function checkPassword(pw, stored) {
  const [salt] = String(stored).split(":");
  if (!salt) return false;
  const again = await hashPassword(pw, salt);
  if (again.length !== stored.length) return false;
  let diff = 0;
  for (let i = 0; i < again.length; i++) diff |= again.charCodeAt(i) ^ stored.charCodeAt(i);
  return diff === 0;
}

async function sha256(s) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return b64e(new Uint8Array(h));
}

async function checkTurnstile(secret, token, ip) {
  if (!token) return false;
  const f = new FormData();
  f.append("secret", secret); f.append("response", token); f.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: f });
  const d = await r.json().catch(() => ({}));
  return !!d.success;
}

function b64e(u8) { return btoa(String.fromCharCode(...u8)); }
function b64d(s) { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }

function corsHeaders(req, env) {
  const origin = req.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const h = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Vary": "Origin" };
  if (allowed.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
