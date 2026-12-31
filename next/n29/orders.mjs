// Run inside the unpacked kit. No connection to the user's running server.
import { BUILD } from "./next/storage/editor-src/release.mjs";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = mkdtempSync(join(tmpdir(), "order-pilot-"));
const password = randomBytes(20).toString("hex");
const project = "OrderPilot";
const users = ["design", "sub", "review", "read"].map((user, i) => {
  const salt = randomBytes(16).toString("hex");
  return {
    user,
    project,
    role: ["designer", "designer", "reviewer", "reader"][i],
    passwordHash: salt + ":" + scryptSync(password, salt, 32).toString("hex"),
  };
});
const path = (name) => join(dir, name);
const config = (database) =>
  writeFileSync(path("config.json"), JSON.stringify({ database, users }), { mode: 0o600 });
let server, origin;
async function start(init) {
  server = spawn(
    process.execPath,
    ["next/npm/bin/team.mjs", path("config.json"), "0", ...(init ? ["--init"] : [])],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const [line] = await Promise.race([
    once(server.stdout, "data", { signal: AbortSignal.timeout(10000) }),
    once(server, "exit"),
  ]);
  origin = String(line).trim();
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
}
async function stop() {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return;
  const done = once(server, "exit");
  server.kill();
  await done;
}
async function login(user) {
  const headers = {
    Origin: origin,
    "Content-Type": "application/json",
    "X-Screen-User": user,
    "X-Screen-Project": project,
  };
  async function send(name, body, status = 200, build = BUILD) {
    const res = await fetch(origin + "/api/" + name, {
      headers: { ...headers, ...(build ? { "X-Screen-Build": build } : {}) },
      method: name === "login" ? "POST" : body ? "PUT" : "GET",
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (name === "login") headers.Cookie = res.headers.get("set-cookie").split(";")[0];
    const data = await res.json();
    assert.equal(res.status, status, name + " " + res.status + " " + (data.error || ""));
    return { data, tag: res.headers.get("etag") };
  }
  await send("login", { user, password });
  return {
    send,
    read: () => send("rows"),
    save: async (row, openedAt, status, id = randomUUID(), build) =>
      (await send("rows", { row, openedAt, requestId: id }, status, build)).data,
  };
}
const cases = [
  ["受注検索", "取引先コード", "検索", "S002", "候補一覧", "該当なし", "条件を保持して再検索できる"],
  [
    "受注詳細",
    "受注番号",
    "再注文",
    "S003",
    "商品を引き継ぐ",
    "取消済み",
    "取消済みの注文から再注文できない",
  ],
  ["受注登録", "数量", "確認", "S004", "在庫を再確認", "在庫不足", "在庫不足時は入力した数量を保持する"],
  ["受注確認", "見積番号", "確定", "S005", "受注番号を受け取る", "応答不明", "結果照会まで再送しない"],
  ["登録完了", "受注番号", "一覧に戻る", "S001", "検索条件を復元", "期限切れ", "再認証しても二重登録しない"],
];
const approve = (r) => {
  const d = { ...r.d, review: "受入例を確認", approvedAt: "pending" };
  return { ...r, st: 3, d, approved: [...r.approved, d] };
};
try {
  config("orders.sqlite");
  await start(true);
  const [a, b, r, reader] = await Promise.all(users.map((u) => login(u.user)));
  const key = randomUUID(),
    value =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  await a.send("images", { key, value });
  const rows = [];
  for (const [i, [title, name, event, to, success, fail, test]] of cases.entries()) {
    const id = "S00" + (i + 1);
    const d = {
      id,
      title,
      t: 2,
      owner: "design",
      permission: "営業担当",
      purpose: title,
      event,
      when: "押下時",
      to,
      success,
      fail,
      test,
      note: "",
      answer: "",
      fields: [["F001", name, "担当者入力", "必須", "DISPLAY_ONLY"]],
      names: { F001: name },
      pages: [{ key, w: 1, h: 1, boxes: { F001: [0, 0, 1, 1] } }],
    };
    rows.push(await a.save({ id, d, st: 0, v: 1, rev: 0, approved: [] }));
  }
  const draft = rows[0],
    submit = { ...draft, st: 1 };
  await reader.save(draft, null, 403);
  for (const build of [null, "old"]) await a.save(draft, null, 412, randomUUID(), build);
  await a.save(submit, undefined, 412);
  const opened = (await a.read()).tag;
  users[2].disabled = true;
  config("orders.sqlite");
  await a.save(submit, opened, 403);
  delete users[2].disabled;
  config("orders.sqlite");
  const change = async (i) => {
    const row = rows[i];
    rows[i] = await b.save({ ...row, d: { ...row.d, purpose: row.d.purpose + " 改訂" } });
  };
  await change(1);
  assert.match((await a.save(submit, opened, 409)).error, /S002/);
  const checked = (await a.read()).tag;
  await change(2);
  const token = randomUUID();
  const first = await a.save(submit, checked, 200, token);
  for (let i = 0; i < 10; i++) assert.deepEqual(await a.save(submit, checked, 200, token), first);
  const reviewing = (await r.read()).tag;
  await change(4);
  assert.match((await r.save(approve(first), reviewing, 409)).error, /S005/);
  rows[0] = await r.save(approve(first), (await r.read()).tag);
  for (let i = 1; i < 5; i++) {
    let row = await a.save({ ...rows[i], st: 1 }, (await a.read()).tag);
    if (i === 3) {
      row = await r.save({ ...row, st: 2, d: { ...row.d, note: "照会手順を明記", answer: "" } });
      await b.save({ ...row, st: 1 }, (await b.read()).tag, 422);
      row = await b.save(
        { ...row, st: 1, d: { ...row.d, answer: "受注番号で照会", owner: "sub" } },
        (await b.read()).tag,
      );
    }
    rows[i] = await r.save(approve(row), (await r.read()).tag);
  }
  const original = rows[0].approved[0];
  const revised = await b.save({
    ...rows[0],
    st: 0,
    v: 2,
    d: { ...draft.d, owner: "sub", purpose: "受注検索と再照会" },
  });
  const second = await b.save({ ...revised, st: 1 }, (await b.read()).tag);
  rows[0] = await r.save(approve(second), (await r.read()).tag);
  assert.deepEqual(rows[0].approved[0], original);
  assert.equal(rows[0].approved.length, 2);
  assert.deepEqual((await reader.read()).data, rows);
  const history = await Promise.all(rows.map((x) => reader.send("history?id=" + x.id).then((v) => v.data)));
  assert.equal(history[0].length, 6);
  const vault = (...args) =>
    execFileSync(process.execPath, ["next/vault.mjs", ...args], { stdio: "inherit" });
  vault("keygen", path("key"));
  vault("backup", path("orders.sqlite"), path("key"), path("backup.ssv"));
  await stop();
  vault("restore", path("backup.ssv"), path("key"), path("restored.sqlite"));
  config("restored.sqlite");
  await start(false);
  const restored = await login("read");
  assert.deepEqual((await restored.read()).data, rows);
  for (const [i, row] of rows.entries())
    assert.deepEqual((await restored.send("history?id=" + row.id)).data, history[i]);
  assert.equal((await restored.send("images?key=" + key)).data.value, value);
  console.log(
    "PASS 5 screens, 6 approvals, handover, stale links in both directions, retry x10, restored history & PNG",
  );
} finally {
  await stop();
  rmSync(dir, { recursive: true, force: true });
}
