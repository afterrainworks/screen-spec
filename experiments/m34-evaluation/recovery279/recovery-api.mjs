// Run against an explicit checkout of the reference contract. No real API or application connection.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { clearOrigin } from "./clear-origin.mjs";

const dir = resolve(process.argv[2] ?? ".", "experiments/phase7/admin-recovery");
const { server } = await import(pathToFileURL(resolve(dir, "server.mjs")));
const source = await readFile(resolve(dir, "contract.mjs"), "utf8");
const begin = { type: "begin", valid: true, fresh: true };
const ask = { type: "query" };
const origin = "http://127.0.0.1:8079";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
async function run(api, result, eraseFirst) {
  const ctx = await browser.newContext();
  const target = {
    api,
    authorized: true,
    scope: "test",
    version: "v1",
    key: api === "createNotification" ? "draft-A" : api === "updateUserById" ? "u-002" : "N2",
  };
  const service = server(target, 100);
  try {
    await ctx.route("**/*", async (r) => {
      const url = r.request().url();
      if (url === origin + "/") return r.fulfill({ contentType: "text/html", body: "<!doctype html>" });
      if (url === origin + "/contract.mjs")
        return r.fulfill({ contentType: "text/javascript", body: source });
      return r.abort();
    });
    let page = await ctx.newPage();
    const send = (event, t = target) =>
      page.evaluate(async ([t, e]) => (await import("/contract.mjs")).persist(t, e), [t, event]);
    await page.goto(origin);
    assert.equal((await send({ type: "seed" })).seeded, true);
    const { write } = await send(begin);
    assert.equal(service.accept(write), "pending");
    const { query: early } = await send(ask);
    assert.equal(early.id, write.id);
    assert.equal((await send(service.lookup(early, 1))).row.state, "pending");
    assert.deepEqual(await send(begin), { blocked: true });
    await page.reload();
    assert.equal((await send({ type: "read" })).row.id, write.id);
    const { query } = await send(ask);
    assert.ok(query.seq > early.seq);
    async function erase() {
      page = await clearOrigin(page);
      await page.goto(origin);
      for (const event of [{ type: "read" }, ask, begin])
        assert.deepEqual(await send(event), { blocked: true });
    }
    if (eraseFirst) await erase();
    const expires = result === "expired";
    if (result !== "pending") service.finish(write.id, result !== "failure");
    const reply = service.lookup(query, expires ? 100 : 99);
    assert.equal(reply.result, result);
    if (!eraseFirst) {
      assert.deepEqual(await send(service.lookup(early, 99)), { blocked: true });
      assert.deepEqual(await send(ask, { ...target, authorized: false }), { blocked: true });
      const applied = await send(reply);
      const state = result === "success" ? "done" : result === "failure" ? "failed" : "pending";
      assert.equal(applied.row.state, state);
      if (result === "success" && api === "createNotification") assert.ok(reply.createdId);
      assert.equal(applied.refresh, result === "success" ? (reply.createdId ?? target.key) : undefined);
      assert.equal((await send(reply)).refresh, undefined);
      assert.deepEqual(await send(begin), { blocked: true });
      if (result === "failure") {
        assert.equal(reply.neverExecuted, true);
        assert.deepEqual(await send({ ...begin, confirm: write.id, fresh: false }), { blocked: true });
        const retry = await send({ ...begin, confirm: write.id });
        assert.ok(retry.write && retry.write.id !== write.id);
        assert.equal(service.accept(retry.write), "pending");
        assert.equal(service.accept(write), "failure");
      }
      await erase();
    }
    assert.deepEqual(await send(reply), { blocked: true });
    // The driver alone holds the old ID. Do not seed a new row after deletion.
    const { id, ...withoutId } = query;
    assert.equal(id, write.id);
    assert.equal(service.lookup(withoutId, 99).result, "missing");
    assert.deepEqual(service.lookup(query, expires ? 100 : 99), reply);
    // A never-executed failure releases the reservation unless the confirmed retry already owns it.
    const released = eraseFirst && result === "failure";
    assert.equal(service.accept({ ...write, id: "another-operation" }), released ? "pending" : "rejected");
    assert.equal(service.applied(), Number(result === "success" || expires));
    console.log(
      api,
      result,
      eraseFirst ? "erase before response" : "erase after handling",
      "blocked after erase; no ID => missing",
    );
  } finally {
    await ctx.close();
  }
}
try {
  for (const api of [
    "updateUserById",
    "updateNotificationById",
    "createNotification",
    "archiveNotificationById",
  ])
    for (const result of ["pending", "success", "failure", "expired"])
      for (const first of [true, false]) await run(api, result, first);
} finally {
  await browser.close();
}
