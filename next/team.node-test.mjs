import { BUILD } from "./storage/editor-src/release.mjs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { readFileSync, existsSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const password = "Demo-only-25!";
const designers = Array.from({ length: 20 }, (_, i) => "d" + String(i + 1).padStart(2, "0"));
function member(user, role, project = "EC") {
  const salt = randomBytes(16).toString("hex");
  return { user, role, project, passwordHash: salt + ":" + scryptSync(password, salt, 32).toString("hex") };
}
const users = [
  ...designers.map((u) => member(u, "designer")),
  member("reviewer", "reviewer"),
  member("reviewer2", "reviewer"),
  member("reader", "reader"),
  member("other", "designer", "Other"),
];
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
const serverPath = fileURLToPath(new URL("./npm/bin/team.mjs", import.meta.url));
async function start(path, init = false) {
  const child = spawn(process.execPath, [serverPath, path, "0", ...(init ? ["--init"] : [])], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [msg] = await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("server startup failed");
    }),
  ]);
  const url = String(msg).match(/http:\/\/127.0.0.1:\d+/)[0];
  return {
    url,
    close: async () => {
      child.kill();
      await once(child, "exit");
    },
  };
}
async function client(url, user, project = "EC") {
  const headers = {
    "Content-Type": "application/json",
    Origin: url,
    "X-Screen-Build": BUILD,
    "X-Screen-User": user,
    "X-Screen-Project": project,
  };
  async function api(path, body, status = 200, extra = {}, method = body ? "PUT" : "GET") {
    if (path === "rows" && [1, 3].includes(body?.row?.st) && !("openedAt" in body)) {
      const roster = await fetch(url + "/api/rows", { headers });
      body = { ...body, openedAt: roster.headers.get("etag") };
    }
    const r = await fetch(url + "/api/" + path, {
      method,
      body: JSON.stringify(body),
      headers: { ...headers, ...extra },
    });
    const text = await r.text();
    assert.ok([status].flat().includes(r.status), path + " " + r.status + " " + text.slice(0, 140));
    if (path === "login") headers.Cookie = r.headers.get("set-cookie").split(";")[0];
    return text ? JSON.parse(text) : undefined;
  }
  await api("login", { user, password }, 200, {}, "POST");
  return api;
}
async function seed(url) {
  const actors = await Promise.all(designers.map((user) => client(url, user)));
  const samples = [];
  const rows = await Promise.all(
    actors.map(async (api, i) => {
      const own = [];
      for (let j = 0; j < 9; j++) {
        const started = performance.now();
        own.push(await api("rows", { row: row(i + 1 + j * 20), requestId: randomUUID() }));
        samples.push(performance.now() - started);
      }
      return own;
    }),
  );
  samples.sort((a, b) => a - b);
  console.log("180 inserts 20 sessions, ms p50/p95", samples[89], samples[170]);
  return { actors, rows: rows.flat().sort((a, b) => a.id.localeCompare(b.id)) };
}
if (process.argv.includes("--fixture")) {
  const path = "fixture.json";
  writeFileSync(path, JSON.stringify({ users, database: "fixture.sqlite" }), { mode: 0o600, flag: "wx" });
  const s = await start(path, true);
  try {
    await seed(s.url);
  } finally {
    await s.close();
  }
} else
  test(
    "Team storage: 20 identities, atomic updates, approval and revocation",
    { timeout: 60000 },
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), "ss-team-"));
      const path = join(dir, "config.json");
      const config = () => writeFileSync(path, JSON.stringify({ users, database: "store.sqlite" }));
      config();
      let s = await start(path, true);
      t.after(async () => {
        await s.close();
        rmSync(dir, { recursive: true, force: true });
      });
      const { actors, rows } = await seed(s.url);
      const a = actors[0],
        review = await client(s.url, "reviewer"),
        review2 = await client(s.url, "reviewer2"),
        reader = await client(s.url, "reader"),
        other = await client(s.url, "other", "Other");
      assert.deepEqual(await reader("rows"), rows);
      assert.deepEqual(await other("rows"), []);
      await a("rows", undefined, 403, { "X-Screen-User": "d02" });
      await a("rows", undefined, 403, { Origin: "http://bad.example" });
      await reader("rows", { row: row(191), requestId: randomUUID() }, 403);
      const write = (api, r, status = 200, requestId = randomUUID()) =>
        api("rows", { row: r, requestId }, status);
      const retries = randomUUID();
      const saved = await write(a, rows[0], 200, retries);
      assert.deepEqual(await write(a, rows[0], 200, retries), saved);
      await write(a, rows[1], 409, retries);
      const race = await Promise.all(
        actors.map(async (api, i) => {
          const body = {
            row: { ...rows[1], d: { ...rows[1].d, owner: designers[i] } },
            requestId: randomUUID(),
          };
          return api("rows", body, [200, 409]);
        }),
      );
      assert.equal(race.filter((x) => x.rev === 2).length, 1);
      const winner = race.find((x) => x.rev === 2);
      const losers = race.filter((x) => x.current);
      assert.equal(losers.length, 19);
      for (const item of losers) assert.deepEqual(item.current, winner);
      const started = performance.now();
      const times = [];
      const updated = await Promise.all(
        actors.map(async (api, i) => {
          const own = [];
          for (let j = 0; j < 9; j++) {
            const r = rows[i + 20 * j];
            const latest = r.id === "S001" ? saved : r.id === "S002" ? winner : r;
            const t0 = performance.now();
            own.push(await write(api, { ...latest, d: { ...latest.d, title: r.d.title + " 改訂" } }));
            times.push(performance.now() - t0);
          }
          return own;
        }),
      );
      times.sort((a, b) => a - b);
      console.log(
        "180 updates 20 sessions, ms p50/p95, total",
        times[89],
        times[170],
        performance.now() - started,
      );
      const actual = await reader("rows");
      assert.deepEqual(
        actual,
        updated.flat().sort((a, b) => a.id.localeCompare(b.id)),
      );
      const first = actual[0];
      const restart = performance.now();
      const readTimes = await Promise.all(
        actors.map(async (api) => {
          const t0 = performance.now();
          const snapshot = await api("rows");
          const elapsed = performance.now() - t0;
          assert.equal(snapshot.length, 180);
          assert.equal(snapshot[179].d.fields.length, 253);
          return elapsed;
        }),
      );
      readTimes.sort((a, b) => a - b);
      console.log(
        "20 parallel roster reads, ms p50/p95, total",
        readTimes[9],
        readTimes[18],
        performance.now() - restart,
      );
      await write(a, { ...first, st: 1 }, 422);
      const key = randomUUID(),
        value =
          "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
      await a("images", { key, value });
      assert.equal((await reader("images?key=" + key)).value, value);
      await other("images?key=" + key, undefined, 404);
      const d = {
        ...first.d,
        fields: [saved.d.fields[0]],
        names: { F001: "項目1" },
        pages: [{ key, w: 1, h: 1, boxes: { F001: [0, 0, 1, 1] } }],
      };
      const submitted = await write(a, { ...first, d, st: 1 });
      const snapshot = { ...d, review: "確認済み", approvedAt: "fake" };
      const proposed = { ...submitted, st: 3, d: snapshot, approved: [snapshot] };
      await write(a, proposed, 403);
      await write(review, { ...proposed, d: { ...snapshot, title: "偽装" } }, 403);
      const approvals = await Promise.all([review, review2].map((api) => write(api, proposed, [200, 409])));
      const accepted = approvals.find((r) => !r.current);
      assert.deepEqual(approvals.find((r) => r.current).current, accepted);
      assert.ok(["reviewer", "reviewer2"].includes(accepted.d.approvedBy));
      assert.notEqual(accepted.d.approvedAt, "fake");
      const revised = await write(a, { ...accepted, st: 0, v: 2, d });
      await write(a, { ...revised, approved: [] }, 403);
      assert.equal((await a("history?id=S001")).length, 6);
      const resubmitted = await write(a, { ...revised, st: 1 });
      const returned = await write(review, {
        ...resubmitted,
        st: 2,
        d: { ...resubmitted.d, note: "理由", answer: "" },
      });
      await write(a, { ...returned, st: 1 }, 422);
      await write(a, { ...returned, d: { ...returned.d, note: "変更" } }, 403);
      const secondReview = await write(a, { ...returned, st: 1, d: { ...returned.d, answer: "回答" } });
      assert.deepEqual(secondReview.approved[0], accepted.d);
      await other("images?key=" + key, undefined, 404);
      await reader("images", { key, value }, 403);
      await a("images", { key, value });
      await a("images", { key, value: value.replace("x8AA", "y8AA") }, 409);
      const leak = await other("history?id=S001");
      assert.equal(leak.length, 0);
      await reader("rows", undefined, 403, { "X-Screen-Project": "Other" });
      await reader("rows", undefined, 403, { "X-Screen-User": "" });
      const cli = fileURLToPath(new URL("./vault.mjs", import.meta.url));
      const run = (...args) =>
        execFileSync(process.execPath, [cli, ...args], { cwd: dir, stdio: "pipe" }).toString();
      const missing = join(dir, "store-missing.json");
      writeFileSync(missing, JSON.stringify({ users, database: "missing.db" }));
      assert.throws(
        () => execFileSync(process.execPath, [serverPath, missing, "0"], { stdio: "pipe", timeout: 2000 }),
        (e) => e.status === 1,
      );
      assert.equal(existsSync(join(dir, "missing.db")), false);
      run("keygen", "key");
      run("keygen", "wrong");
      const draftKey = await a("draft-key");
      const t0 = performance.now();
      console.log(run("backup", "store.sqlite", "key", "archive"));
      console.log("snapshot ms", performance.now() - t0);
      assert.throws(() => run("backup", "store.sqlite", "key", "archive"));
      const data = readFileSync(join(dir, "archive"));
      assert.equal(data.includes(Buffer.from(value)), false);
      data[40] ^= 1;
      writeFileSync(join(dir, "corrupt"), data);
      assert.throws(() => run("restore", "corrupt", "key", "bad"));
      assert.throws(() => run("restore", "archive", "wrong", "bad"));
      assert.equal(existsSync(join(dir, "bad")), false);
      assert.throws(() => run("restore", "archive", "key", "store.sqlite"));
      function dump(dbName) {
        const db = new DatabaseSync(join(dir, dbName), { readOnly: true });
        try {
          return ["revisions", "images", "draft_keys"].map((name) =>
            db.prepare("SELECT * FROM " + name + " ORDER BY rowid").all(),
          );
        } finally {
          db.close();
        }
      }
      const complete = dump("store.sqlite");
      const expected = await reader("rows"),
        hist = await reader("history?id=S001");
      await write(a, actual[10]);
      const tr = performance.now();
      console.log(run("restore", "archive", "key", "new.sqlite"));
      console.log("restore ms", performance.now() - tr);
      assert.deepEqual(dump("new.sqlite"), complete);
      const nextPath = join(dir, "new.json");
      writeFileSync(nextPath, JSON.stringify({ users, database: "new.sqlite" }));
      const restored = await start(nextPath);
      try {
        const read = await client(restored.url, "reader");
        assert.deepEqual(await read("rows"), expected);
        assert.deepEqual(await read("history?id=S001"), hist);
        assert.equal((await read("images?key=" + key)).value, value);
        const author = await client(restored.url, "d01");
        assert.deepEqual(await author("draft-key"), draftKey);
        assert.deepEqual(await write(author, rows[0], 200, retries), saved);
        assert.equal((await write(author, actual[10])).rev, actual[10].rev + 1);
      } finally {
        await restored.close();
      }
      await a("logout", {}, 200, {}, "POST");
      await a("rows", undefined, 401);
      users[1].role = "reader";
      config();
      await actors[1]("rows", undefined, 401);
      await s.close();
      s = await start(path);
      const fresh = await client(s.url, "d01");
      assert.deepEqual((await fresh("rows"))[0], secondReview);
      assert.equal((await fresh("images?key=" + key)).value, value);
    },
  );
