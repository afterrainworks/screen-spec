import { Buffer } from "node:buffer";
import { isDeepStrictEqual as same } from "node:util";
import { createHash, randomBytes } from "node:crypto";
import { inspect } from "./contract.mjs";
import { pending } from "./pictures.mjs";
const fail = (status, message, info) => {
  throw Object.assign(Error(message), { status, info });
};
const forbid = () => fail(403, "操作権限または送信内容を確認してください");
const invalid = () => fail(422, "画面の必須項目・画像・形式を確認してください");
const authFail = () => fail(401, "もう一度ログインしてください");
const keyPattern = /^[A-Za-z0-9_-]{1,100}$/;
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
function validate(d, images) {
  if (
    textKeys.some((k) => typeof d[k] !== "string") ||
    !Array.isArray(d.fields) ||
    d.fields.length > 5000 ||
    d.fields.some(
      (f) =>
        !Array.isArray(f) || f.length !== 5 || f.some((v) => typeof v !== "string") || !/^F\d+$/.test(f[0]),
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
      Object.values(p.boxes).some((a) => !Array.isArray(a) || a.length !== 4 || !a.every(Number.isFinite))
    )
      invalid();
    const image = images.get(p.key);
    if (!image || image.w !== p.w || image.h !== p.h) invalid();
  }
}
function transition(old, row, { user, role }, at, previousUser, images) {
  const { id, st, v, d, approved } = row;
  if (!idPattern.test(id) || typeof id !== "string" || d?.id !== id || !Array.isArray(approved)) invalid();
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
    validate(d, images);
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
      validate(old.d, images);
      ready(old.d);
      next.d = { ...old.d, review: d.review, approvedAt: at, approvedBy: user };
      next.approved = [...history, next.d];
    } else forbid();
  } else forbid();
  return next;
}
function image({ role }, { key, value }) {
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
  return { png, w, h };
}
const designers = Array.from({ length: 20 }, (_, i) => "d" + String(i + 1).padStart(2, "0"));
function row(index) {
  const id = "S" + String(index).padStart(3, "0");
  return {
    id,
    st: 0,
    v: 1,
    rev: 0,
    approved: [],
    d: {
      id,
      title: ["顧客検索", "顧客登録", "顧客編集", "顧客確認", "登録完了"][index - 1] || "注文管理 " + index,
      t: 2,
      owner: designers[(index - 1) % 20],
      purpose: "注文の照合",
      permission: "担当者",
      fields: Array.from({ length: index === 180 ? 253 : 12 }, (_, i) => [
        "F" + String(i + 1).padStart(3, "0"),
        "項目" + (i + 1),
        "担当者入力",
        "任意",
        "DISPLAY_ONLY",
      ]),
      event: "検索",
      when: "押下時",
      success: "結果表示",
      fail: "エラー",
      test: "指定した注文の表示",
      to: "一覧",
      note: "",
      answer: "",
    },
  };
}
const hash = (v) => createHash("sha256").update(v).digest("hex");
const samples = Array.from({ length: 180 }, (_, i) => row(i + 1));
const base = new Map(samples.map((r) => [r.id, r]));
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", Vary: "Cookie" };
function result(value, status = 200, extra = {}) {
  return Response.json(value, { status, headers: { ...headers, ...extra } });
}
function identify(id, env) {
  if (!id) authFail();
  const user = hash(id).slice(0, 32);
  // No membership list means per-user isolation, including after any audience change.
  if (env.TEAM_MEMBERS === undefined)
    return { user, role: "designer", project: "EC-Trial", canSubmit: false, space: "private-" + user };
  const members = JSON.parse(env.TEAM_MEMBERS);
  const entry = members[user];
  if (
    !entry ||
    typeof entry.project !== "string" ||
    !keyPattern.test(entry.project) ||
    entry.project === "EC-Trial" ||
    !["reader", "designer", "reviewer"].includes(entry.role)
  )
    forbid();
  const canSubmit = Object.values(members).some((m) => m.project === entry.project && m.role === "reviewer");
  return { user, canSubmit, role: entry.role, project: entry.project, space: "group-" + entry.project };
}
const ledgerTag = (space, seq) => '"n27-' + hash(space).slice(0, 16) + "-" + seq + '"';
const normalize = (value) => (value || "").normalize("NFKC").trim().toUpperCase();
function mentions(source, target) {
  if (!source || !target) return false;
  const text = normalize(source.to);
  const title = normalize(target.title);
  return text.split(/[^A-Z0-9_-]+/).includes(target.id) || (!!title && text.includes(title));
}
// Compare both ends of changed links. No field arrays or approval bodies cross D1.
async function checkedHead(q, space, openedAt, old, next) {
  const since = Number(typeof openedAt === "string" && openedAt.match(/-(\d+)"$/)?.[1]);
  if (!Number.isSafeInteger(since) || ledgerTag(space, since) !== openedAt)
    fail(412, "台帳を再読込してください");
  const { n } = await q("SELECT coalesce(max(seq),0) n FROM revisions WHERE project=?", space).first();
  if (since > n) fail(412, "台帳を再読込してください");
  if (n === since) return n;
  const { results } = await q(
    `WITH changed AS (
       SELECT id, max(seq) lastSeq FROM revisions
       WHERE project=? AND seq>? AND seq<=? AND id<>? GROUP BY id
     )
     SELECT c.id, b.seq prior,
       json_extract(b.body,'$.d.title') oldTitle, json_extract(b.body,'$.d.to') oldTo,
       json_extract(a.body,'$.d.title') title, json_extract(a.body,'$.d.to') dest
     FROM changed c JOIN revisions a ON a.seq=c.lastSeq
     LEFT JOIN revisions b ON b.seq=(
       SELECT max(seq) FROM revisions WHERE project=? AND id=c.id AND seq<=?
     )`,
    space,
    since,
    n,
    next.id,
    space,
    since,
  ).all();
  for (const x of results) {
    const before = x.prior ? { id: x.id, title: x.oldTitle, to: x.oldTo } : base.get(x.id)?.d;
    const after = { id: x.id, title: x.title, to: x.dest };
    for (const other of [before, after]) {
      if (mentions(next.d, other) || mentions(other, next.d) || mentions(other, old?.d))
        fail(409, "関連画面 " + x.id + " が更新されました。再読込して遷移を確認してください。", {
          current: old,
        });
    }
  }
  return n;
}
async function save(q, actor, { row: r, requestId, openedAt }) {
  const { user, space, role } = actor;
  if (role === "reader" || (r?.st === 1 && !actor.canSubmit)) forbid();
  if (typeof requestId !== "string" || !keyPattern.test(requestId) || typeof r?.id !== "string") invalid();
  const digest = hash(JSON.stringify(r));
  const repeated = async () => {
    const prior = await q(
      "SELECT digest,body FROM revisions WHERE project=? AND actor=? AND request=?",
      space,
      user,
      requestId,
    ).first();
    if (prior && prior.digest !== digest) fail(409, "保存IDが重複しています");
    return prior && JSON.parse(prior.body);
  };
  const retry = await repeated();
  if (retry) return retry;
  const read = () =>
    q(
      "SELECT body,actor FROM revisions WHERE project=? AND id=? ORDER BY rev DESC LIMIT 1",
      space,
      r.id,
    ).first();
  const stored = await read(),
    old = stored ? JSON.parse(stored.body) : base.get(r.id);
  async function conflict() {
    const replay = await repeated();
    if (replay) return replay;
    const now = await read();
    fail(409, "別の変更があります", { current: now ? JSON.parse(now.body) : old });
  }
  if ((r.rev ?? 0) !== (old?.rev ?? 0)) return conflict();
  const keys = r.d?.pages ?? [];
  if (!Array.isArray(keys) || keys.length > 80 || keys.some((p) => typeof p?.key !== "string")) invalid();
  const imgs = new Map();
  if (keys.length) {
    const found = await q(
      "SELECT key,w,h FROM images WHERE project=? AND key IN (SELECT value FROM json_each(?))",
      space,
      JSON.stringify(keys.map((p) => p.key)),
    ).all();
    for (const item of found.results) imgs.set(item.key, item);
  }
  const at = new Date().toISOString();
  const next = transition(old, r, actor, at, stored?.actor, imgs);
  const body = JSON.stringify(next);
  if (Buffer.byteLength(body) > 1500000) fail(413, "履歴を含む画面の容量を超えました");
  // A concurrent write between the check and INSERT invalidates the check.
  // Re-evaluate unrelated changes without ever advancing the user's baseline.
  const guard = next.st === 1 || next.st === 3;
  for (let attempt = 0; attempt < (guard ? 3 : 1); attempt++) {
    let head;
    if (guard) {
      try {
        head = await checkedHead(q, space, openedAt, old, next);
      } catch (error) {
        const replay = await repeated();
        if (replay) return replay;
        throw error;
      }
    }
    const saved = await q(
      "INSERT OR IGNORE INTO revisions(project,id,rev,actor,at,request,digest,body) SELECT ?,?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(rev) FROM revisions WHERE project=? AND id=?),0)=?" +
        (guard ? " AND COALESCE((SELECT MAX(seq) FROM revisions WHERE project=?),0)=?" : ""),
      space,
      r.id,
      next.rev,
      user,
      at,
      requestId,
      digest,
      body,
      space,
      r.id,
      next.rev - 1,
      ...(guard ? [space, head] : []),
    ).run();
    if (saved.meta.changes) return next;
    if (guard && (JSON.parse((await read())?.body || "null")?.rev ?? 0) !== next.rev - 1) break;
  }
  return conflict();
}
export async function handle(req, env, id) {
  try {
    const a = identify(id, env),
      { space, user, project, role } = a;
    const url = new URL(req.url),
      path = url.pathname.slice(5),
      verb = req.method;
    if (req.headers.get("sec-fetch-site") === "cross-site") forbid();
    if (path === "session" && verb === "GET") return result({ user, project, role, canSubmit: a.canSubmit });
    if (req.headers.get("x-screen-user") !== user || req.headers.get("x-screen-project") !== project)
      forbid();
    const q = (s, ...args) => env.DB.prepare(s).bind(...args);
    if (verb === "GET") {
      if (path === "draft-key") {
        const secret = randomBytes(32).toString("base64");
        const [, out] = await env.DB.batch([
          q("INSERT OR IGNORE INTO draft_keys(project,actor,secret) VALUES(?,?,?)", space, user, secret),
          q("SELECT secret FROM draft_keys WHERE project=? AND actor=?", space, user),
        ]);
        return result(out.results[0]);
      }
      if (path === "rows") {
        const { n } = await q("SELECT coalesce(max(seq),0) n FROM revisions WHERE project=?", space).first();
        const tag = ledgerTag(space, n);
        if (req.headers.get("if-none-match") === tag)
          return new Response(null, { status: 304, headers: { ...headers, ETag: tag } });
        const current = new Map(base);
        if (n) {
          const { results } = await q(
            "SELECT body FROM revisions WHERE seq IN (SELECT max(seq) FROM revisions WHERE project=? AND seq<=? GROUP BY id)",
            space,
            n,
          ).all();
          for (const v of results) {
            const r = JSON.parse(v.body);
            current.set(r.id, r);
          }
        }
        return result(
          [...current.values()].sort((x, y) => x.id.localeCompare(y.id)),
          200,
          { ETag: tag },
        );
      }
      if (path === "history") {
        const { results } = await q(
          "SELECT actor AS user,at,body FROM revisions WHERE project=? AND id=? ORDER BY rev DESC LIMIT 100",
          space,
          url.searchParams.get("id"),
        ).all();
        return result(results.map(({ user, at, body }) => ({ user, at, row: JSON.parse(body) })));
      }
      if (path === "images") {
        const item = await q(
          "SELECT digest FROM images WHERE project=? AND key=?",
          space,
          url.searchParams.get("key"),
        ).first();
        if (item) {
          const obj = await env.BUCKET.get(space + "/" + item.digest);
          if (!obj) fail(503, "画像を読み込めません");
          const bytes = Buffer.from(await obj.arrayBuffer());
          if (hash(bytes) !== item.digest) fail(503, "画像の不整合");
          return result({ value: "data:image/png;base64," + bytes.toString("base64") });
        }
      }
    } else if (verb === "PUT") {
      if (
        req.headers.get("origin") !== url.origin ||
        req.headers.get("content-type")?.split(";")[0] !== "application/json"
      )
        forbid();
      const limit = path === "images" ? 12000000 : 1800000;
      if (Number(req.headers.get("content-length")) > limit) fail(413, "容量超過");
      const buf = await req.arrayBuffer();
      if (buf.byteLength > limit) fail(413, "容量超過");
      const body = JSON.parse(new TextDecoder().decode(buf));
      if (path === "rows") return result(await save(q, a, body));
      if (path === "images") {
        const { png, w, h } = image(a, body),
          digest = hash(png),
          name = space + "/" + digest;
        const found = await q("SELECT digest FROM images WHERE project=? AND key=?", space, body.key).first();
        if (found && found.digest !== digest) fail(409, "画像IDの重複");
        await env.BUCKET.put(name, png, { onlyIf: { etagDoesNotMatch: "*" } });
        const [, out] = await env.DB.batch([
          q(
            "INSERT OR IGNORE INTO images(project,key,digest,w,h) VALUES(?,?,?,?,?)",
            space,
            body.key,
            digest,
            w,
            h,
          ),
          q("SELECT digest FROM images WHERE project=? AND key=?", space, body.key),
        ]);
        if (out.results[0].digest !== digest) fail(409, "画像IDの重複");
        return result({ ok: true });
      }
    }
    fail(404, "該当なし");
  } catch (e) {
    return result({ error: e.status ? e.message : "処理に失敗しました", ...e.info }, e.status || 500);
  }
}
