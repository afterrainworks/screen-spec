#!/usr/bin/env node
import { createServer } from "node:http";
import { createServer as secureServer } from "node:https";
import { readFileSync, existsSync, openSync, closeSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { promisify, isDeepStrictEqual as same } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { BUILD } from "../../storage/editor-src/release.mjs";
import { inspect } from "../contract.mjs";
import { pending } from "../pictures.mjs";

process.umask(0o077);
const file = process.argv[2],
  port = Number(process.argv[3] ?? 4318);
const read = (path) => readFileSync(new URL("../web/" + path, import.meta.url));
const initial = JSON.parse(readFileSync(file, "utf8"));
const dbName = initial.database;
const pathOf = (name) => resolve(dirname(file), name);
const dbPath = pathOf(dbName);
const tls = initial.tls;
const secure = tls !== undefined;
const oidc = initial.oidc;
if (process.env.SCREEN_CONTAINER === "1" && (!oidc || dbName !== "../data/fixture.sqlite"))
  throw Error("Compose requires OIDC and the backed-up database");
if (oidc && (!secure || tls.ca)) throw Error("OIDC requires server TLS without a client CA");
const provider = oidc ? (await import("../../n31/oidc.mjs")).provider(oidc) : null;
const sessionName = provider ? "__Host-ssTeam" : "ssTeam";
const cookie = provider
  ? "; HttpOnly; SameSite=Strict; Path=/; Secure"
  : "; HttpOnly; SameSite=Strict; Path=/api" + (secure ? "; Secure" : "");
const transport = secure
  ? {
      key: readFileSync(pathOf(tls.key)),
      cert: readFileSync(pathOf(tls.cert)),
      ca: provider ? undefined : readFileSync(pathOf(tls.ca)),
      requestCert: !provider,
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
    }
  : null;
const ttl = initial.sessionMinutes ?? 480;
if (!Number.isInteger(ttl) || ttl < 1 || ttl > 480) throw Error("Invalid sessionMinutes");
const init = process.argv[4] === "--init";
if (init && ["-wal", "-shm", "-journal"].some((s) => existsSync(dbPath + s)))
  throw Error("Existing database files");
if (init) closeSync(openSync(dbPath, "wx", 0o600));
else if (!statSync(dbPath).size) throw Error("Empty database");
const db = new DatabaseSync(dbPath);
if (!init) {
  db.prepare("SELECT seq FROM revisions LIMIT 1").get();
  db.prepare("SELECT key FROM images LIMIT 1").get();
}
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA synchronous=FULL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS revisions(
 seq INTEGER PRIMARY KEY,project TEXT NOT NULL,id TEXT NOT NULL,rev INTEGER NOT NULL,
 actor TEXT NOT NULL,at TEXT NOT NULL,request TEXT NOT NULL,digest TEXT NOT NULL,body TEXT NOT NULL,
 UNIQUE(project,id,rev),UNIQUE(project,actor,request));
CREATE TABLE IF NOT EXISTS draft_keys(project TEXT,user TEXT,secret TEXT NOT NULL,PRIMARY KEY(project,user));
CREATE TABLE IF NOT EXISTS images(project TEXT,key TEXT,value TEXT,w INTEGER,h INTEGER,PRIMARY KEY(project,key));
`);
const q = (sql) => db.prepare(sql);
const fail = (status, message, info) => {
  throw Object.assign(Error(message), { status, info });
};
const forbid = () => fail(403, "操作権限または送信内容を確認してください");
const invalid = () => fail(422, "画面の必須項目・画像・形式を確認してください");
const authFail = () => fail(401, "もう一度ログインしてください");
const sessions = new Map(),
  attempts = new Map();
const keyPattern = /^[A-Za-z0-9_-]{1,100}$/;
function member(user) {
  const config = JSON.parse(readFileSync(file, "utf8"));
  const matches = config.users.filter((x) => x.user === user);
  const m = matches[0];
  if (
    config.database !== dbName ||
    !same(config.tls, tls) ||
    !same(config.oidc, oidc) ||
    (config.sessionMinutes ?? 480) !== ttl ||
    matches.length !== 1 ||
    typeof user !== "string" ||
    !keyPattern.test(user) ||
    typeof m.project !== "string" ||
    !keyPattern.test(m.project) ||
    !["reader", "designer", "reviewer"].includes(m.role) ||
    m.disabled ||
    (provider
      ? typeof m.sub !== "string" ||
        !m.sub ||
        config.users.filter((x) => x.sub === m.sub).length !== 1
      : !/^([a-f0-9]{32}):([a-f0-9]{64})$/.test(m.passwordHash))
  )
    authFail();
  return m;
}
function publicUser({ user, role, project }) {
  const canSubmit = JSON.parse(readFileSync(file, "utf8")).users.some(
    (m) => m.project === project && m.role === "reviewer" && !m.disabled && m.user !== user,
  );
  return { user, role, project, canSubmit };
}
function certificate(req, m) {
  if (
    secure &&
    !provider &&
    (!req.socket.authorized ||
      !m.fingerprint256 ||
      req.socket.getPeerCertificate().fingerprint256 !== m.fingerprint256)
  )
    authFail();
}
function identity(req, session, allowSwitch) {
  const entry = sessions.get(session);
  if (!entry || entry.expires <= Date.now()) {
    sessions.delete(session);
    authFail();
  }
  certificate(req, entry.m);
  let current;
  try {
    current = member(entry.m.user);
  } catch {
    sessions.delete(session);
    authFail();
  }
  if (!same(current, entry.m)) {
    sessions.delete(session);
    authFail();
  }
  if (
    !allowSwitch &&
    (req.headers["x-screen-user"] !== current.user ||
      req.headers["x-screen-project"] !== current.project)
  )
    forbid();
  return publicUser(current);
}
const hashPassword = promisify(scrypt);
async function login(req, { user, password }) {
  if (
    typeof user !== "string" ||
    typeof password !== "string" ||
    !password ||
    password.length > 512
  )
    authFail();
  const m = member(user);
  certificate(req, m);
  const a = attempts.get(user);
  if (a?.until > Date.now() && a.count >= 6) fail(429, "しばらく待ってから再試行してください");
  attempts.set(
    user,
    a?.until > Date.now() ? { ...a, count: a.count + 1 } : { count: 1, until: Date.now() + 60000 },
  );
  const [salt, hash] = m.passwordHash.split(":");
  if (
    !timingSafeEqual(await hashPassword(password, salt, 32), Buffer.from(hash, "hex")) ||
    !same(member(user), m)
  )
    authFail();
  attempts.delete(user);
  return issue(m);
}
function issue(m) {
  for (const [key, value] of sessions) if (value.expires < Date.now()) sessions.delete(key);
  const token = randomBytes(32).toString("hex");
  sessions.set(token, { m, expires: Date.now() + ttl * 60000 });
  return { token, account: publicUser(m) };
}
const idPattern = /^[A-Z][A-Z0-9_-]{1,19}$/;
const textKeys = [
  "title",
  "purpose",
  "owner",
  "permission",
  "event",
  "when",
  "success",
  "fail",
  "test",
  "to",
  "note",
  "answer",
];
const ready = (d) => {
  if (
    !d.fields.length ||
    d.fields.some((f) => f.some((x) => !x.trim())) ||
    textKeys.slice(0, -2).some((k) => !d[k].trim()) ||
    (d.note && !d.answer.trim()) ||
    inspect(d.contract?.links || [], null, d.fields).some(Boolean) ||
    pending(d).length
  )
    invalid();
};
function validate(d, project) {
  if (
    textKeys.some((k) => typeof d[k] !== "string") ||
    !Array.isArray(d.fields) ||
    d.fields.length > 5000 ||
    d.fields.some(
      (f) =>
        !Array.isArray(f) ||
        f.length !== 5 ||
        f.some((v) => typeof v !== "string") ||
        !/^F\d+$/.test(f[0]),
    ) ||
    new Set(d.fields.map((f) => f[0])).size !== d.fields.length
  )
    invalid();
  if (!Number.isInteger(d.t) || d.t < 0 || d.t > 5) invalid();
  if (
    d.contract != null &&
    (!Array.isArray(d.contract.links) ||
      JSON.stringify(d.contract.links).length > 256000 ||
      d.contract.links.some(
        (x) =>
          !x ||
          [
            "key",
            "id",
            "name",
            "route",
            "side",
            "field",
            "type",
            "title",
            "version",
            "format",
            "loc",
            "status",
          ].some((k) => typeof x[k] !== "string"),
      ))
  )
    invalid();
  if (!Array.isArray(d.pages ?? [])) invalid();
  for (const p of d.pages ?? []) {
    if (
      !p ||
      typeof p.key !== "string" ||
      !p.boxes ||
      typeof p.boxes !== "object" ||
      Array.isArray(p.boxes) ||
      Object.values(p.boxes).some(
        (a) => !Array.isArray(a) || a.length !== 4 || !a.every(Number.isFinite),
      )
    )
      invalid();
    const image = q("SELECT w,h FROM images WHERE project=? AND key=?").get(project, p.key);
    if (!image || image.w !== p.w || image.h !== p.h) invalid();
  }
}
function transition(old, row, { user, role, project }, at, previousUser) {
  const { id, st, v, d, approved } = row;
  if (!idPattern.test(id) || typeof id !== "string" || d?.id !== id || !Array.isArray(approved))
    invalid();
  const history = old?.approved ?? [];
  const version = (old?.v ?? 1) + (old?.st === 3 ? 1 : 0);
  const next = { id, st, v, d, approved: history, rev: (old?.rev ?? 0) + 1 };
  if (role === "designer") {
    if (
      !same(history, approved) ||
      v !== version ||
      old?.st === 1 ||
      ![old?.st === 2 ? 2 : 0, 1].includes(st) ||
      ((!old || old.st === 3) && st !== 0)
    )
      forbid();
    if (
      d.note !== (old?.st === 2 ? old.d.note : "") ||
      d.approvedAt != null ||
      d.review != null ||
      d.approvedBy != null
    )
      forbid();
    validate(d, project);
    if (st === 1) ready(d);
  } else if (role === "reviewer" && old?.st === 1 && v === old.v && user !== previousUser) {
    if (st === 2) {
      if (
        typeof d.note !== "string" ||
        !d.note.trim() ||
        !same(history, approved) ||
        !same(d, { ...old.d, note: d.note, answer: "" })
      )
        forbid();
    } else if (st === 3) {
      if (
        typeof d.review !== "string" ||
        !d.review.trim() ||
        !same(d, { ...old.d, review: d.review, approvedAt: d.approvedAt }) ||
        !same(approved, [...history, d])
      )
        forbid();
      validate(old.d, project);
      ready(old.d);
      next.d = { ...old.d, review: d.review, approvedAt: at, approvedBy: user };
      next.approved = [...history, next.d];
    } else forbid();
  } else forbid();
  return next;
}
const normalize = (value) => (value || "").normalize("NFKC").trim().toUpperCase();
function mentions(source, target) {
  if (!source || !target) return false;
  const text = normalize(source.to);
  const title = normalize(target.title);
  return text.split(/[^A-Z0-9_-]+/).includes(target.id) || (!!title && text.includes(title));
}

// Hold the SQLite writer lock for both the related-screen check and the insert.
const ledgerTag = (project, n) => JSON.stringify(project + ":" + n);
function checkLinks(project, openedAt, old, next) {
  const since = Number(typeof openedAt === "string" ? openedAt.match(/:(\d+)"$/)?.[1] : NaN);
  const n = q("SELECT coalesce(max(seq),0) n FROM revisions WHERE project=?").get(project).n;
  if (!Number.isSafeInteger(since) || since > n || ledgerTag(project, since) !== openedAt)
    fail(412, "台帳を再読込してください");
  if (n === since) return;
  const results = q(`WITH changed AS (
       SELECT id, max(seq) lastSeq FROM revisions
       WHERE project=? AND seq>? AND seq<=? AND id<>? GROUP BY id
     )
     SELECT c.id, b.seq prior,
       json_extract(b.body,'$.d.title') oldTitle, json_extract(b.body,'$.d.to') oldTo,
       json_extract(a.body,'$.d.title') title, json_extract(a.body,'$.d.to') dest
     FROM changed c JOIN revisions a ON a.seq=c.lastSeq
     LEFT JOIN revisions b ON b.seq=(
       SELECT max(seq) FROM revisions WHERE project=? AND id=c.id AND seq<=?
     )`).all(project, since, n, next.id, project, since);
  for (const x of results) {
    const before = x.prior ? { id: x.id, title: x.oldTitle, to: x.oldTo } : null;
    const after = { id: x.id, title: x.title, to: x.dest };
    for (const other of [before, after]) {
      if (mentions(next.d, other) || mentions(other, next.d) || mentions(other, old?.d))
        fail(409, "関連画面 " + x.id + " が更新されました。再読込して遷移を確認してください。", {
          current: old,
        });
    }
  }
}
function save(actor, { row, requestId, openedAt }) {
  const { user, project, role } = actor;
  if (role === "reader") forbid();
  if (typeof requestId !== "string" || !keyPattern.test(requestId) || typeof row?.id !== "string")
    invalid();
  const digest = createHash("sha256").update(JSON.stringify(row)).digest("hex");
  db.exec("BEGIN IMMEDIATE");
  try {
    const retry = q(
      "SELECT digest,body FROM revisions WHERE project=? AND actor=? AND request=?",
    ).get(project, user, requestId);
    if (retry) {
      if (digest !== retry.digest) fail(409, "同じ保存IDに異なる内容が指定されました");
      db.exec("COMMIT");
      return JSON.parse(retry.body);
    }
    const stored = q(
      "SELECT body,actor FROM revisions WHERE project=? AND id=? ORDER BY rev DESC LIMIT 1",
    ).get(project, row.id);
    const old = stored ? JSON.parse(stored.body) : null;
    if ((old?.rev ?? 0) !== (row.rev ?? 0)) fail(409, "別の変更があります", { current: old });
    const at = new Date().toISOString();
    const next = transition(old, row, actor, at, stored?.actor);
    if (next.st === 1 && !actor.canSubmit) forbid();
    if (next.st === 1 || next.st === 3) checkLinks(project, openedAt, old, next);
    q(
      "INSERT INTO revisions(project,id,rev,actor,at,request,digest,body) VALUES(?,?,?,?,?,?,?,?)",
    ).run(project, next.id, next.rev, user, at, requestId, digest, JSON.stringify(next));
    db.exec("COMMIT");
    return next;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
function image({ project, role }, { key, value }) {
  if (role !== "designer") forbid();
  const prefix = "data:image/png;base64,";
  if (
    typeof key !== "string" ||
    !keyPattern.test(key) ||
    typeof value !== "string" ||
    !value.startsWith(prefix)
  )
    invalid();
  const png = Buffer.from(value.slice(prefix.length), "base64");
  if (
    png.length < 32 ||
    png.toString("hex", 0, 8) !== "89504e470d0a1a0a" ||
    png.toString("ascii", 12, 16) !== "IHDR" ||
    png.toString("base64") !== value.slice(prefix.length)
  )
    invalid();
  const w = png.readUInt32BE(16),
    h = png.readUInt32BE(20);
  if (!w || !h || w * h > 24000000) invalid();
  const r = q("INSERT OR IGNORE INTO images VALUES(?,?,?,?,?)").run(project, key, value, w, h);
  if (
    !r.changes &&
    q("SELECT value FROM images WHERE project=? AND key=?").get(project, key).value !== value
  )
    fail(409, "画像IDの重複");
  return { ok: true };
}
// One cached serialization per project. The revision sequence is authoritative even
// when another local process advances this SQLite database.
const rosterCache = new Map();
function roster(project, tag) {
  const cached = rosterCache.get(project);
  if (cached?.tag === tag) return cached.bytes;
  const rows = q(
    "SELECT body FROM revisions WHERE seq IN (SELECT max(seq) FROM revisions WHERE project=? GROUP BY id) ORDER BY id",
  ).all(project);
  const bytes = Buffer.from("[" + rows.map((r) => r.body).join(",") + "]");
  rosterCache.set(project, { tag, bytes });
  return bytes;
}
const handle = async (req, res) => {
  const json = "application/json; charset=utf-8";
  const send = (status, data, type = json) => {
    res.writeHead(status, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    });
    res.end(type === json && !Buffer.isBuffer(data) ? JSON.stringify(data) : data);
  };
  try {
    const origin = provider
      ? oidc.origin
      : (secure ? "https://" : "http://") + "127.0.0.1:" + server.address().port;
    const write = req.method !== "GET";
    const url = new URL(req.url, origin);
    const { pathname: path, searchParams } = url;
    if (req.headers.host !== new URL(origin).host || url.origin !== origin) forbid();
    const session = req.headers.cookie
      ?.split(/; */)
      .find((c) => c.startsWith(sessionName + "="))
      ?.slice(sessionName.length + 1);
    if (provider && !write && path === "/oidc/callback") {
      try {
        const sub = await provider.finish(req, url);
        const match = JSON.parse(readFileSync(file, "utf8")).users.find((x) => x.sub === sub);
        const m = member(match?.user);
        if (m.sub !== sub) authFail();
        sessions.delete(session);
        res.setHeader("Set-Cookie", [sessionName + "=" + issue(m).token + cookie, provider.clear]);
        return send(
          200,
          '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/"><a href="/">開く</a>',
          "text/html; charset=utf-8",
        );
      } catch {
        authFail();
      }
    }
    if (
      ((write || req.headers.origin) && req.headers.origin !== origin) ||
      req.headers["sec-fetch-site"] === "cross-site"
    )
      forbid();
    if (provider && !write && path === "/oidc/start") {
      try {
        await provider.start(res);
      } catch {
        fail(503, "認証サービスを確認してください");
      }
      return send(302, null);
    }
    if (provider && !write && (path === "/" || path === "/index.html")) {
      try {
        identity(req, session, true);
      } catch {
        return send(
          200,
          '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Screen Spec</title><main><h1>Screen Spec</h1><a href="/oidc/start">組織アカウントでログイン</a></main>',
          "text/html; charset=utf-8",
        );
      }
    }
    if (!write && (path === "/" || path === "/index.html"))
      return send(
        200,
        read("index.html")
          .toString()
          .replace("SCREEN_SPEC_PROJECT_KEY", "team")
          .replace("SCREEN_SPEC_PROJECT_NAME", "Team"),
        "text/html; charset=utf-8",
      );
    if (!write && path === "/Screen-Spec-Figma.zip")
      return send(200, read("Screen-Spec-Figma.zip"), "application/zip");
    const route = req.method + " " + path;
    if (provider && route === "POST /api/login") forbid();
    let body = {};
    if (write) {
      if (req.headers["content-type"]?.split(";")[0] !== "application/json") forbid();
      if (route !== "POST /api/login") identity(req, session, false);
      const chunks = [];
      let total = 0;
      const limit =
        path === "/api/images" ? 40 * 1024 * 1024 : path === "/api/rows" ? 8 * 1024 * 1024 : 4096;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > limit) fail(413, "容量超過");
        chunks.push(chunk);
      }
      try {
        body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
      } catch {
        invalid();
      }
      if (!body || typeof body !== "object") invalid();
    }
    if (route === "POST /api/login") {
      const { token, account } = await login(req, body);
      sessions.delete(session);
      res.setHeader("Set-Cookie", sessionName + "=" + token + cookie);
      return send(200, account);
    }
    const a = identity(req, session, route === "GET /api/session");
    if (req.method === "PUT" && req.headers["x-screen-build"] !== BUILD)
      fail(412, "保存版が変わりました。再読込してください");
    switch (route) {
      case "GET /api/draft-key": {
        q("INSERT OR IGNORE INTO draft_keys VALUES(?,?,?)").run(
          a.project,
          a.user,
          randomBytes(32).toString("base64"),
        );
        return send(
          200,
          q("SELECT secret FROM draft_keys WHERE project=? AND user=?").get(a.project, a.user),
        );
      }
      case "GET /api/session":
        return send(200, a);
      case "POST /api/logout":
        sessions.delete(session);
        res.setHeader("Set-Cookie", sessionName + "=; Max-Age=0" + cookie);
        return send(200, { ok: true });
      case "GET /api/rows": {
        const tag = ledgerTag(
          a.project,
          q("SELECT coalesce(max(seq),0) AS n FROM revisions WHERE project=?").get(a.project).n,
        );
        res.setHeader("ETag", tag);
        if (req.headers["if-none-match"] === tag) return send(304);
        return send(200, roster(a.project, tag));
      }
      case "PUT /api/rows":
        return send(200, save(a, body));
      case "GET /api/history":
        return send(
          200,
          q(
            "SELECT actor AS user,at,body FROM revisions WHERE project=? AND id=? ORDER BY rev DESC LIMIT 100",
          )
            .all(a.project, searchParams.get("id"))
            .map(({ user, at, body }) => ({ user, at, row: JSON.parse(body) })),
        );
      case "PUT /api/images":
        return send(200, image(a, body));
      case "GET /api/images": {
        const found = q("SELECT value FROM images WHERE project=? AND key=?").get(
          a.project,
          searchParams.get("key"),
        );
        if (found) return send(200, found);
        break;
      }
    }
    fail(404, "見つかりません");
  } catch (e) {
    send(e.status || 500, {
      error: e.status ? e.message : "処理を完了できませんでした",
      ...e.info,
    });
  }
};
const server = secure ? secureServer(transport, handle) : createServer(handle);
server.listen(
  port,
  provider && process.env.SCREEN_CONTAINER === "1" ? "0.0.0.0" : "127.0.0.1",
  () =>
    console.log(
      oidc?.origin ?? (secure ? "https" : "http") + "://127.0.0.1:" + server.address().port,
    ),
);
