// Black-box recovery drill. Only synthetic rows and disposable local bindings.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { BUILD } from "../editor-src/release.mjs";

const modules = [
  "cloud/local-worker.mjs",
  "cloud/service.mjs",
  "cloud/contract.mjs",
  "cloud/pictures.mjs",
  "editor-src/release.mjs",
].map((path) => ({ type: "ESModule", path }));
const origin = "https://drill.invalid";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const change = (r, purpose) => ({ ...r, d: { ...r.d, purpose } });
const dir = mkdtempSync(join(tmpdir(), "screen-drill-"));
const file = join(dir, "history.json");
let outbound = 0;

async function run(name, fresh, test) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules,
      compatibilityDate: "2026-04-01",
      compatibilityFlags: ["nodejs_compat"],
      d1Databases: ["DB"],
      r2Buckets: ["BUCKET"],
      resourcePersistencePath: join(dir, name),
      outboundService: () => {
        outbound++;
        return new Response(null, { status: 403 });
      },
    }),
  );
  try {
    const db = await mf.getD1Database("DB");
    if (fresh) {
      for (const f of readdirSync("drizzle")
        .filter((f) => f.endsWith(".sql"))
        .sort()) {
        for (const sql of readFileSync("drizzle/" + f, "utf8").split("--> statement-breakpoint"))
          if (sql.trim()) await db.prepare(sql.trim()).run();
      }
    }
    const headers = {};
    async function api(path, data, expected = 200) {
      const res = await mf.dispatchFetch(origin + "/api/" + path, {
        method: data ? "PUT" : "GET",
        redirect: "manual",
        headers: { ...headers, origin, "content-type": "application/json", "X-Screen-Build": BUILD },
        body: JSON.stringify(data),
      });
      assert.ok([expected].flat().includes(res.status), path + " HTTP " + res.status);
      return { status: res.status, value: await res.json() };
    }
    const { value: user } = await api("session");
    Object.assign(headers, { "X-Screen-User": user.user, "X-Screen-Project": user.project });
    const rows = async () => (await api("rows")).value;
    const history = async () => (await api("history?id=S001")).value;
    const put = (row, requestId, status) => api("rows", { row, requestId }, status);
    const dump = async () => (await db.prepare("SELECT * FROM revisions ORDER BY seq").all()).results;
    await test({ db, rows, history, put, dump });
    assert.equal(outbound, 0);
  } finally {
    await mf.dispose();
  }
}

let checksum, original, first, snapshot, restored;
async function restore({ db, dump }, bytes) {
  assert.equal((await dump()).length, 0, "target not empty");
  assert.ok(digest(bytes) === checksum, "backup damaged");
  const records = JSON.parse(bytes);
  assert.deepEqual(
    records.map((r) => r.rev),
    [1, 2],
  );
  const fields = "seq,project,id,rev,actor,at,request,digest,body";
  await db.batch(
    records.map((r) =>
      db
        .prepare("INSERT INTO revisions (" + fields + ") VALUES (?,?,?,?,?,?,?,?,?)")
        .bind(...fields.split(",").map((k) => r[k])),
    ),
  );
  assert.deepEqual(await dump(), records);
}

try {
  await run("source", true, async ({ rows, history, put, dump }) => {
    const initial = await rows();
    assert.equal(initial.length, 180);
    original = change(initial[0], "first");
    await put(original, "lost"); // discard the response after commit
    const retries = await Promise.all(Array.from({ length: 10 }, () => put(original, "lost")));
    first = retries[0].value;
    assert.equal(first.rev, 1);
    assert.equal(first.d.purpose, "first");
    for (const r of retries) assert.deepEqual(r.value, first);
    assert.equal((await dump()).length, 1);
    await put(change(original, "different"), "lost", 409);
    await put(change(first, "second"), "next");
    snapshot = { rows: await rows(), history: await history() };
    const bytes = JSON.stringify(await dump());
    checksum = digest(bytes);
    writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
    console.log("PASS lost response, 10 retries, mismatched request rejected");
  });
  await run("target", true, async (target) => {
    const { rows, history, put, dump } = target;
    const bytes = readFileSync(file);
    await assert.rejects(restore(target, bytes.subarray(1)), /backup damaged/);
    await restore(target, bytes);
    await assert.rejects(restore(target, bytes), /target not empty/);
    assert.deepEqual(await rows(), snapshot.rows);
    assert.deepEqual(await history(), snapshot.history);
    assert.deepEqual((await put(original, "lost")).value, first);
    const current = snapshot.rows[0];
    assert.equal(current.rev, 2);
    assert.equal(current.d.purpose, "second");
    assert.deepEqual((await put(first, "stale", 409)).value.current, current);
    const race = await Promise.all(
      Array.from({ length: 20 }, (_, i) => put(change(current, "winner-" + i), "race-" + i, [200, 409])),
    );
    const wins = race.filter((r) => r.status === 200);
    assert.equal(wins.length, 1);
    const winner = wins[0].value;
    assert.equal(winner.rev, 3);
    assert.equal(winner.d.purpose, "winner-" + race.indexOf(wins[0]));
    for (const r of race) if (r.status === 409) assert.deepEqual(r.value.current, winner);
    assert.equal((await dump()).length, 3);
    restored = { rows: await rows(), history: await history() };
    assert.deepEqual(restored.rows, [winner, ...snapshot.rows.slice(1)]);
    assert.deepEqual(restored.history.slice(1), snapshot.history);
    console.log("PASS restored 180 rows, corruption/overwrite rejected, CAS 1/20");
  });
  await run("target", false, async ({ rows, history, put, dump }) => {
    assert.deepEqual((await put(original, "lost")).value, first);
    assert.deepEqual(await rows(), restored.rows);
    assert.deepEqual(await history(), restored.history);
    assert.equal((await dump()).length, 3);
    console.log("PASS restart, replay, history and current rows unchanged, outbound=0");
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
