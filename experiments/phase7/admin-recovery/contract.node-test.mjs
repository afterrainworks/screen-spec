import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { transition, slot } from "./contract.mjs";

const actions = ["updateUserById", "updateNotificationById", "createNotification", "archiveNotificationById"];
const target = { scope: "team", key: "A", version: "v1", authorized: true };
const begin = { type: "begin", valid: true, fresh: true };
const ask = { type: "query" };
const reply = (query, result, extra = {}) => ({ type: "resolve", ...query, result, ...extra });
function fixture(api) {
  const t = { ...target, api };
  let row = null,
    writes = 0,
    effects = 0;
  function send(event, context = t) {
    const change = transition(row, context, event);
    if (change.row) row = structuredClone(change.row);
    if (change.write) writes++;
    if (change.refresh) effects++;
    return change;
  }
  const x = send(begin).write;
  return { send, x, t, counts: () => [writes, effects] };
}
for (const api of actions) {
  test("M38.2 " + api + " 照会順序・期限・再取得・矛盾", () => {
    const { send, x, t, counts } = fixture(api);
    assert.ok(x.id);
    const old = send(ask).query;
    for (const result of ["pending", "missing", "timeout", "expired", "unapplied", "failure"]) {
      const q = send(ask).query;
      assert.equal(send(reply(q, result)).row.state, "pending");
      assert.equal(send(begin).write, undefined);
    }
    const q = send(ask).query;
    const ok = api === "createNotification" ? { createdId: "new" } : {};
    for (const bad of [
      old,
      { ...q, scope: "other" },
      { ...q, id: "other" },
      { ...q, key: "B" },
      { ...q, version: "v2" },
      { ...q, api: "other" },
    ])
      assert.equal(send(reply(bad, "success", ok)).refresh, undefined);
    if (api === "createNotification") assert.equal(send(reply(q, "success")).refresh, undefined);
    assert.equal(send(reply(q, "success", ok)).refresh, ok.createdId ?? t.key);
    assert.equal(send(reply(q, "success", ok)).refresh, undefined);
    assert.equal(send({ type: "read" }).row.state, "done");
    assert.equal(send(reply(q, "failure", { neverExecuted: true })).row.state, "conflict");
    assert.equal(send(begin).write, undefined);
    assert.deepEqual(counts(), [1, 1]);
  });
  test("M38.2 " + api + " 確定失敗後だけ再確認してYを採番", () => {
    const { send, x, t, counts } = fixture(api);
    const q = send(ask).query;
    assert.equal(send(reply(q, "failure", { neverExecuted: true })).row.state, "failed");
    const again = { ...begin, confirm: x.id };
    for (const e of [
      begin,
      { ...again, valid: false },
      { ...again, fresh: false },
      { ...again, confirm: "other" },
    ])
      assert.equal(send(e).write, undefined);
    for (const event of [again, ask, { type: "read" }])
      assert.deepEqual(send(event, { ...t, authorized: false }), { blocked: true });
    assert.equal(send(again, { ...t, version: "v2" }).write, undefined);
    const y = send(again).write;
    assert.ok(y.id && y.id !== x.id);
    assert.equal(send(again).write, undefined);
    assert.equal(send(reply(q, "success", { createdId: "stale" })).refresh, undefined);
    assert.equal(send(ask).query.id, y.id);
    assert.deepEqual(counts(), [2, 0]);
  });
}
test("M38.2 競合対象と破損記録", () => {
  const t = { ...target, api: actions[1] };
  assert.equal(slot(t), slot({ ...t, api: actions[3], version: "v9" }));
  for (const other of [{ key: "B" }, { scope: "other" }, { api: actions[2] }, { api: actions[0] }])
    assert.notEqual(slot(t), slot({ ...t, ...other }));
  for (const row of [undefined, {}, false, { state: "failed" }])
    assert.deepEqual(transition(row, t, begin), { blocked: true });
});

test("M38.2 実タブの競合・再読込・記録消失", async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/google-chrome" });
  try {
    const context = await browser.newContext();
    const source = readFileSync(new URL("./contract.mjs", import.meta.url), "utf8");
    await context.route("https://admin.test/**", (route) =>
      route.fulfill(
        route.request().url().endsWith(".mjs")
          ? { contentType: "text/javascript", body: source }
          : { contentType: "text/html", body: "<!doctype html><title>検証</title>" },
      ),
    );
    const a = await context.newPage(),
      b = await context.newPage();
    await Promise.all([a.goto("https://admin.test/"), b.goto("https://admin.test/index.html")]);
    const run = (page, t, event) =>
      page.evaluate(
        async (args) => {
          const { persist } = await import("./contract.mjs");
          return persist(...args);
        },
        [t, event],
      );
    for (const api of actions) {
      const t = { ...target, api, key: api };
      await run(a, t, { type: "seed" });
      const other = api === actions[1] ? { ...t, api: actions[3] } : t;
      const both = await Promise.all([run(a, t, begin), run(b, other, begin)]);
      assert.equal(both.filter((x) => x.write).length, 1);
      const winner = both[0].write ? t : other;
      const x = both.find((v) => v.write).write;
      await a.reload();
      assert.equal((await run(a, t, begin)).write, undefined);
      assert.equal((await run(a, winner, ask)).query.id, x.id);
      const q = (await run(b, winner, ask)).query;
      const ok = reply(q, "success", { createdId: "new" });
      const done = await Promise.all([run(a, winner, ok), run(b, winner, ok)]);
      assert.equal(done.filter((v) => v.refresh).length, 1);
      assert.equal((await run(b, winner, begin)).write, undefined);
    }
    const draft = { ...target, api: actions[2], key: "draft-2" };
    assert.deepEqual(await run(a, draft, begin), { blocked: true });
    await run(a, draft, { type: "seed" });
    const first = (await run(b, draft, { ...begin, body: "sample" })).write;
    assert.ok(first);
    const independent = { ...draft, key: "draft-3" };
    await run(b, independent, { type: "seed" });
    const second = (await run(a, independent, { ...begin, body: "sample" })).write;
    assert.ok(second && first.id !== second.id);
    const stored = (await run(b, draft, { type: "read" })).row;
    assert.ok(!JSON.stringify(stored).includes("sample"));
    const q = (await run(a, draft, ask)).query;
    await run(b, draft, reply(q, "failure", { neverExecuted: true }));
    const again = { ...begin, confirm: first.id };
    const retry = await Promise.all([run(a, draft, again), run(b, draft, again)]);
    assert.equal(retry.filter((v) => v.write).length, 1);
    assert.notEqual(retry.find((v) => v.write).write.id, first.id);
    assert.deepEqual(await run(a, draft, { type: "seed" }), { blocked: true });
    await b.evaluate(
      () =>
        new Promise((resolve) => {
          indexedDB.deleteDatabase("admin279").onsuccess = () => resolve();
        }),
    );
    assert.deepEqual(await run(a, draft, begin), { blocked: true });
  } finally {
    await browser.close();
  }
});

for (const api of actions)
  test("M38.2 " + api + " 模擬APIの重複排除・確定失敗・照会期限", async () => {
    const { server } = await import("./server.mjs");
    const { send, x, t } = fixture(api);
    const service = server(t, 100);
    const q = send(ask).query;
    assert.equal(service.lookup(q, 0).result, "missing");
    assert.equal(service.accept(x), "pending");
    assert.equal(service.accept({ ...x, version: "old" }), "rejected");
    assert.equal(service.accept({ ...x, id: "another" }), "rejected");
    assert.equal(service.accept(x), "pending");
    service.finish(x.id, false);
    service.finish(x.id, true);
    assert.equal(service.accept(x), "failure");
    assert.equal(send(service.lookup(q, 10)).row.state, "failed");
    const y = send({ ...begin, confirm: x.id }).write;
    assert.equal(service.accept(y), "pending");
    service.finish(y.id, true);
    service.finish(y.id, true);
    assert.equal(service.accept(y), "success");
    const latest = send(ask).query;
    assert.equal(service.lookup({ ...latest, key: "other" }, 11).result, "missing");
    const success = service.lookup(latest, 99);
    assert.equal(send(success).refresh, api === actions[2] ? success.createdId : t.key);
    assert.equal(service.lookup(latest, 100).result, "expired");
    assert.equal(service.accept(x), "failure");
    assert.equal(service.applied(), 1);
  });

test("M38.2 期限後の照会と不完全な失敗記録では再送しない", () => {
  const { t, send, x } = fixture(actions[0]);
  assert.equal(send(reply(send(ask).query, "expired")).row.state, "pending");
  assert.equal(send({ ...begin, confirm: x.id }).write, undefined);
  for (const seq of [0, 1])
    assert.deepEqual(transition({ ...x, state: "failed", seq }, t, { ...begin, confirm: x.id }), {
      blocked: true,
    });
});

for (const api of actions)
  test("M38.2 " + api + " 確定後の再照会で矛盾した場合は再確認を止める", () => {
    const { send, x, counts } = fixture(api);
    const q1 = send(ask).query;
    assert.equal(send(reply(q1, "failure", { neverExecuted: true })).row.state, "failed");
    const q2 = send(ask).query;
    assert.ok(q2 && q2.seq > q1.seq);
    const again = { ...begin, confirm: x.id };
    assert.equal(send(again).write, undefined);
    assert.equal(send(reply(q2, "missing")).row.state, "failed");
    assert.equal(send(again).write, undefined);
    const q3 = send(ask).query;
    assert.equal(send(reply(q3, "success", { createdId: "assigned" })).row.state, "conflict");
    assert.equal(send(again).write, undefined);
    assert.deepEqual(counts(), [1, 0]);
  });
