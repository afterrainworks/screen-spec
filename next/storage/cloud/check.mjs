import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync, readdirSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { handle } from "./service.mjs";
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    script: "export default {fetch(){return new Response()}}",
    d1Databases: ["DB", "RESTORE"],
    r2Buckets: ["BUCKET", "FILES"],
    compatibilityDate: "2026-04-01",
  }),
);
try {
  const DB = await mf.getD1Database("DB"),
    BUCKET = await mf.getR2Bucket("BUCKET");
  for (const s of readFileSync(
    "drizzle/" + readdirSync("drizzle").find((f) => f.endsWith(".sql")),
    "utf8",
  ).split("--> statement-breakpoint"))
    await DB.prepare(s.trim()).run();
  const names = Array.from({ length: 20 }, (_, i) => "user" + i),
    hash = (x) => createHash("sha256").update(x).digest("hex").slice(0, 32);
  const env = {
    DB,
    BUCKET,
    TEAM_MEMBERS: JSON.stringify(
      Object.fromEntries(
        [...names, "review1", "review2", "reader", "other"].map((x) => [
          hash(x),
          {
            role: x.startsWith("review") ? "reviewer" : x === "reader" ? "reader" : "designer",
            project: x === "other" ? "Other" : "EC",
          },
        ]),
      ),
    ),
  };
  function client(id, vars = env) {
    return async (path, data, status = 200, extra = {}) => {
      const res = await handle(
        new Request("https://trial.example/api/" + path, {
          method: data ? "PUT" : "GET",
          headers: {
            "x-screen-project":
              vars.TEAM_MEMBERS === undefined ? "EC-Trial" : id === "other" ? "Other" : "EC",
            "x-screen-user": hash(id || ""),
            origin: "https://trial.example",
            "content-type": "application/json",
            ...extra,
          },
          body: data ? JSON.stringify(data) : undefined,
        }),
        vars,
        id,
      );
      const x = await res.json();
      if (path === "rows" && !data && res.ok) {
        Object.defineProperty(x, "etag", { value: res.headers.get("etag") });
      }
      assert.ok(
        [status].flat().includes(res.status),
        path + " " + res.status + " " + JSON.stringify(x).slice(0, 80),
      );
      return x;
    };
  }
  const users = names.map((x) => client(x)),
    a = users[0],
    reader = client("reader"),
    other = client("other");
  await client(null)("session", null, 401);
  await client("not-registered")("session", null, 403);
  const initial = await a("rows");
  assert.equal(initial.length, 180);
  assert.equal(initial.at(-1).d.fields.length, 253);
  assert.equal((await a("draft-key")).secret, (await client(names[0])("draft-key")).secret);
  assert.notEqual((await a("draft-key")).secret, (await users[1]("draft-key")).secret);
  const write = (user, row, status = 200, requestId = randomUUID(), extra) =>
    user("rows", { row, requestId }, status, extra);
  await write(reader, initial[0], 403);
  await write(a, initial[0], 403, randomUUID(), { origin: "https://unrelated.example" });
  const times = [];
  await Promise.all(
    users.map(async (user, i) => {
      for (let j = i; j < 180; j += 20) {
        const row = initial[j],
          start = performance.now();
        await write(user, { ...row, d: { ...row.d, purpose: "検証" + j } });
        times.push(performance.now() - start);
      }
    }),
  );
  const after = await reader("rows");
  assert.equal(after.filter((r, i) => r.d.purpose === "検証" + i).length, 180);
  console.log("180 matched, local p95 ms", times.sort((x, y) => x - y)[170]);
  assert.equal((await other("rows"))[0].rev, 0);
  const race = await Promise.all(users.map((u) => write(u, after[0], [200, 409])));
  assert.equal(race.filter((x) => x.current).length, 19);
  const req = randomUUID();
  const saved = await write(a, after[1], 200, req);
  assert.deepEqual(await write(a, after[1], 200, req), saved);
  await write(a, after[2], 409, req);
  const key = randomUUID(),
    value =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  await a("images", { key, value });
  await a("images", { key, value });
  await other("images?key=" + key, null, 404);
  assert.equal((await reader("images?key=" + key)).value, value);
  const d = {
    ...saved.d,
    fields: [saved.d.fields[0]],
    names: { F001: "項目1" },
    pages: [{ key, w: 1, h: 1, boxes: { F001: [0, 0, 1, 1] } }],
  };
  // N28.3 checks the ledger as it appeared when each participant opened the screen.
  const openedAt = (await a("rows")).etag;
  assert.ok(openedAt);
  const sent = await a("rows", { row: { ...saved, st: 1, d }, requestId: randomUUID(), openedAt });
  const snap = { ...d, review: "確認済み", approvedAt: "fake" };
  const decision = { ...sent, st: 3, d: snap, approved: [snap] };
  const approvals = await Promise.all(
    ["review1", "review2"].map(async (n) => {
      const reviewer = client(n);
      const openedAt = (await reviewer("rows")).etag;
      assert.ok(openedAt);
      return reviewer("rows", { row: decision, requestId: randomUUID(), openedAt }, [200, 409]);
    }),
  );
  assert.equal(approvals.filter((x) => x.current).length, 1);
  const history = await reader("history?id=S002");
  assert.equal(history[0].row.approved.length, 1);
  assert.notEqual(history[0].row.d.approvedAt, "fake");
  const isolated = { DB, BUCKET };
  const me = client("me", isolated),
    another = client("another", isolated);
  assert.equal((await me("session")).canSubmit, false);
  await write(me, { ...initial[0], d: { ...initial[0].d, title: "private" } });
  assert.equal((await client("me", isolated)("rows"))[0].d.title, "private");
  assert.notEqual((await another("rows"))[0].d.title, "private");
  await write(me, { ...initial[0], st: 1 }, 403);
  const target = await mf.getD1Database("RESTORE"),
    bucket = await mf.getR2Bucket("FILES");
  for (const s of readFileSync(
    "drizzle/" + readdirSync("drizzle").find((f) => f.endsWith(".sql")),
    "utf8",
  ).split("--> statement-breakpoint"))
    await target.prepare(s.trim()).run();
  for (const name of ["images", "draft_keys", "revisions"]) {
    const rows = (await DB.prepare("SELECT * FROM " + name + " ORDER BY rowid").all()).results;
    for (let i = 0; i < rows.length; i += 40)
      await target.batch(
        rows.slice(i, i + 40).map((r) =>
          target
            .prepare(
              "INSERT INTO " +
                name +
                " VALUES (" +
                Object.keys(r)
                  .map(() => "?")
                  .join(",") +
                ")",
            )
            .bind(...Object.values(r)),
        ),
      );
    assert.deepEqual((await target.prepare("SELECT * FROM " + name + " ORDER BY rowid").all()).results, rows);
    console.log("restored", name, rows.length);
  }
  for (const item of (await BUCKET.list()).objects)
    await bucket.put(item.key, await (await BUCKET.get(item.key)).arrayBuffer());
  const reloaded = client("reader", { ...env, DB: target, BUCKET: bucket });
  assert.deepEqual(await reloaded("rows"), await reader("rows"));
  assert.deepEqual(await reloaded("history?id=S002"), history);
  assert.equal((await reloaded("images?key=" + key)).value, value);
  console.log("CAS 1/20, approval 1/2, D1/R2, identity & isolation passed");
} finally {
  await mf.dispose();
}
