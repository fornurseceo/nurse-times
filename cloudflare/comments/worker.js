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

const LIMIT = { name: 20, password: 30, body: 1000 };
const WAIT_SEC = 15;            // 같은 IP 는 15초에 한 번만 작성

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      const url = new URL(req.url);
      const ip = req.headers.get("CF-Connecting-IP") || "0.0.0.0";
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
      return json({ error: "잠시 후 다시 시도해 주세요." }, 500, cors);
    }
  },
};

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
async function remove(env, id, d, cors) {
  const c = await env.DB.prepare("SELECT pw, parent, deleted FROM comments WHERE id = ?").bind(id).first();
  if (!c || c.deleted) return json({ error: "이미 없는 댓글입니다." }, 404, cors);
  const pw = String(d.password || "");
  const admin = env.ADMIN_PASSWORD && pw === env.ADMIN_PASSWORD;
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
  const h = { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
  if (allowed.includes(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
