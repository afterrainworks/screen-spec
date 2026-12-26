// Black-box check of a locally served, unmodified Viewer. Isolated contexts only.
import { chromium, expect } from "@playwright/test";
import assert from "node:assert/strict";
import { clearOrigin } from "./clear-origin.mjs";
import { cases } from "./expectations.mjs";
const root = new URL(process.argv[2]);
assert.equal(root.hostname, "127.0.0.1");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const ui = (p) => p.locator("main .dsl-review");
const btn = (p, name) => ui(p).getByRole("button", { name, exact: typeof name === "string" });
const edit = (p) => btn(p, "編集する");
const target = new URL("?screen=user-edit&userId=u-002", root).href;
const key = "screen-spec:user-update:v1:" + root.pathname + ":u-002";
const token = (p) => p.evaluate((k) => localStorage.getItem(k), key);
// Observe the existing ledger without provisioning a missing database.
async function stored(p) {
  return p.evaluate(
    (k) =>
      new Promise((resolve, reject) => {
        const r = indexedDB.open("screen-spec:viewer-updates");
        r.onupgradeneeded = () => r.transaction.abort();
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const db = r.result;
          try {
            const tx = db.transaction("pending", "readonly");
            const q = tx.objectStore("pending").get(k);
            tx.oncomplete = () => resolve(q.result);
            tx.onabort = () => reject(tx.error);
          } catch (error) {
            reject(error);
          } finally {
            db.close();
          }
        };
      }),
    key,
  );
}
async function prepare(p) {
  await edit(p).click();
  await p.getByLabel("氏名", { exact: true }).fill("試験花子");
  await p.getByLabel("模擬応答").selectOption("unknown");
}
async function pending(p) {
  await expect(ui(p).getByRole("status").filter({ hasText: "更新結果を確認してください" })).toBeVisible();
  await expect(edit(p)).toBeDisabled();
  await expect(btn(p, /保存する|再試行/)).toHaveCount(0);
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}
async function trial(width, route) {
  const ctx = await browser.newContext({ viewport: { width, height: 850 } });
  ctx.setDefaultTimeout(4000);
  const errors = [];
  ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
  ctx.on("request", (r) => {
    if (r.method() !== "GET") errors.push(r.method());
  });
  try {
    const a = await ctx.newPage();
    await a.goto(new URL("?screen=user-list", root).href);
    await btn(a, "佐藤花子を開く").click();
    await expect(a).toHaveURL(target);
    const cdp = await ctx.newCDPSession(a);
    await cdp.send("DOMStorage.enable");
    const claims = [];
    for (const event of ["domStorageItemAdded", "domStorageItemUpdated"])
      cdp.on("DOMStorage." + event, (e) => {
        if (e.storageId.isLocalStorage && e.key === key) claims.push(e.newValue);
      });
    await prepare(a);
    let p = a;
    if (route === "race") {
      p = await ctx.newPage();
      await p.goto(target);
      await prepare(p);
      // Both forms are ready before either tab submits. Do not bypass locks or change app code.
      await Promise.all(
        [a, p].map((page) => page.locator("main .dsl-review form").evaluate((f) => f.requestSubmit())),
      );
    } else await btn(a, "保存する").click();
    await pending(a);
    const first = await token(a);
    assert.match(first, /^[a-f0-9-]{36}$/);
    assert.equal(await stored(a), first);
    if (route === "erase") {
      p = await clearOrigin(a);
      await p.goto(target);
      await expect(ui(p)).toContainText("対象 u-002");
      await edit(p).waitFor();
      if (await edit(p).isEnabled()) {
        await prepare(p);
        await btn(p, "保存する").click();
        await pending(p);
        const next = await stored(p);
        assert.match(next, /^[a-f0-9-]{36}$/);
        assert.notEqual(next, first);
        assert.equal(await token(p), next);
        assert.deepEqual(errors, []);
        return "repeat";
      }
      await pending(p);
      assert.equal(await stored(p), first);
      assert.deepEqual(errors, []);
      return "restored";
    }
    if (route === "actor") {
      const actor = ui(a).getByLabel("操作者");
      await actor.selectOption("viewer");
      await pending(a);
      await expect(ui(a).getByText("模擬照会で結果を確認")).toHaveCount(0);
      await actor.selectOption("admin");
    } else if (route === "list") {
      await ui(a).getByText("一覧へ戻る", { exact: true }).first().click();
      await btn(a, "佐藤花子を開く").click();
    } else if (route === "reload") await a.reload();
    else if (route === "tab") {
      p = await ctx.newPage();
      await p.goto(target);
    } else if (route === "history") {
      await a.goBack();
      await btn(a, "佐藤花子を開く").waitFor();
      await a.goForward();
    } else if (route === "failure") {
      await ui(a).getByText("模擬照会で結果を確認").click();
      await btn(a, /確定失敗/).click();
      await expect(edit(a)).toBeEnabled();
      assert.equal(await token(a), null);
      assert.equal(await stored(a), undefined);
      await prepare(a);
      await btn(a, "保存する").click();
      await pending(a);
      assert.notEqual(await token(a), first);
      assert.equal(await stored(a), await token(a));
    } else if (route === "other") {
      p = await ctx.newPage();
      await p.goto(target.replace("u-002", "u-001"));
      await expect(edit(p)).toBeEnabled();
      await p.goto(target);
    } else if (route === "corrupt") {
      await a.evaluate((k) => localStorage.setItem(k, "invalid"), key);
      await a.reload();
      await expect(ui(a).getByRole("alert")).toContainText("保存できません");
      await expect(btn(a, /編集する|保存する/)).toHaveCount(0);
      assert.deepEqual(errors, []);
      return "blocked";
    } else if (route === "loss" || route === "alias") {
      if (route === "loss") {
        await a.evaluate((k) => localStorage.removeItem(k), key);
        assert.equal(await token(a), null);
        await a.reload();
      } else {
        p = await ctx.newPage();
        await p.goto(new URL("index.html" + new URL(target).search, root).href);
      }
      await expect(ui(p)).toContainText("対象 u-002");
      if (await edit(p).isEnabled()) {
        await prepare(p);
        await btn(p, "保存する").click();
        await pending(p);
        const next = await p.evaluate(() =>
          localStorage.getItem("screen-spec:user-update:v1:" + location.pathname + ":u-002"),
        );
        assert.ok(next && next !== first);
        assert.deepEqual(errors, []);
        return "repeat";
      }
    }
    await pending(p);
    await expect.poll(() => claims.length).toBe(route === "failure" ? 2 : 1);
    if (route !== "failure") {
      assert.equal(await stored(p), first);
      const cache = await token(p);
      if (route !== "loss" || cache !== null) assert.equal(cache, first);
    }
    assert.deepEqual(errors, []);
    return route === "failure" ? "new-operation" : "held";
  } finally {
    await ctx.close();
  }
}
try {
  console.log(browser.version());
  const base = cases.filter((c) => c.op === "user");
  await Promise.all(
    [1280, 320].map(async (width) => {
      const routes = base.filter((c) => c.width === width).map((c) => c.route);
      for (const route of process.argv.includes("--erase")
        ? ["erase"]
        : [...routes, "other", "failure", "corrupt", "race", "loss", "alias"]) {
        try {
          const result = await trial(width, route);
          console.log(width, route, result);
          if (result === "repeat") process.exitCode ||= 1;
        } catch (e) {
          process.exitCode = 2;
          console.log(width, route, "INCONCLUSIVE", e.message.slice(0, 210));
        }
      }
    }),
  );
} finally {
  await browser.close();
}
