// Local contexts only. The Viewer supplies the unknown outcome and all storage/lock behavior.
import assert from "node:assert/strict";
import { expect } from "@playwright/test";

const controls = ["reload", "query", "fragment", "same-path-tab", "malformed", "redirect"];
const risks = ["lost-reload", "lost-live", "lost-new-tab", "alias", "reverse-alias"];
const region = (p) => p.getByRole("region", { name: "ユーザー編集" });
const edit = (p) => region(p).getByRole("button", { name: "編集する", exact: true });
const pending = (p) => region(p).getByRole("status").filter({ hasText: "更新結果を確認してください" });
async function save(p) {
  await edit(p).click();
  await region(p).getByLabel("氏名", { exact: true }).fill("試験花子");
  await region(p).getByLabel("模擬応答").selectOption("unknown");
  await region(p).getByRole("button", { name: "保存する" }).click();
  await expect(pending(p)).toBeVisible();
}
async function attempt(browser, root, width, route) {
  const ctx = await browser.newContext({ viewport: { width, height: 850 } });
  try {
    const calls = [],
      errors = [];
    ctx.setDefaultTimeout(6000);
    ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
    ctx.on("request", (r) => {
      if (r.method() !== "GET") errors.push(r.method());
    });
    await ctx.exposeFunction("record279", (r) => calls.push(r));
    const a = await ctx.newPage();
    const dir = new URL("?screen=user-edit&userId=u-002", root);
    const index = new URL("index.html" + dir.search, root);
    if (route === "redirect") {
      await ctx.route("**/index.html*", (r) => r.fulfill({ status: 308, headers: { location: dir.href } }));
    }
    const start = route === "reverse-alias" ? index : dir;
    await a.goto(start.href);
    await save(a);
    await expect.poll(() => calls.length).toBe(1);
    assert.equal(calls[0].api, "Users.updateUserById");
    assert.equal(calls[0].args[0], "u-002");
    const storeKey = "screen-spec:user-update:v1:" + start.pathname + ":u-002";
    const stored = (p) => p.evaluate((k) => localStorage.getItem(k), storeKey);
    const before = await stored(a);
    assert.ok(before, "Missing baseline pending record");
    let p = a;
    if (route === "malformed") {
      await a.evaluate((k) => localStorage.setItem(k, "broken"), storeKey);
      await a.reload();
      await expect(region(a).getByRole("alert")).toContainText("保存できません");
      await expect(region(a).getByRole("button", { name: /編集する|保存する/ })).toHaveCount(0);
      assert.equal(calls.length, 1);
      assert.deepEqual(errors, []);
      return "blocked";
    }
    if (route.startsWith("lost-")) {
      const source = route === "lost-live" ? await ctx.newPage() : a;
      if (source !== a) await source.goto(start.href);
      await source.evaluate((k) => localStorage.removeItem(k), storeKey);
      assert.equal(await stored(a), null);
      if (route === "lost-live")
        await expect(edit(a))
          .toBeEnabled({ timeout: 1500 })
          .catch(() => {});
    }
    if (route === "reload" || route === "lost-reload") await a.reload();
    else if (route !== "lost-live") {
      p = await ctx.newPage();
      const to =
        route === "alias" || route === "redirect"
          ? index
          : route === "reverse-alias"
            ? dir
            : new URL(start.href);
      if (route === "query") to.search = "?userId=u-002&screen=user-edit";
      if (route === "fragment") to.hash = "anchor";
      await p.goto(to.href);
      await expect(p).toHaveURL(route === "redirect" ? dir.href : to.href);
    }
    await expect(region(p)).toContainText("対象 u-002");
    await edit(p).waitFor();
    if (await edit(p).isEnabled()) {
      await save(p);
      await expect.poll(() => calls.length).toBe(2);
      assert.equal(calls[1].api, calls[0].api);
      assert.deepEqual(calls[1].args, calls[0].args);
      const latest = await p.evaluate(() =>
        localStorage.getItem("screen-spec:user-update:v1:" + location.pathname + ":u-002"),
      );
      assert.ok(latest && latest !== before);
      if (route.includes("alias")) assert.equal(await stored(a), before);
    } else {
      await expect(pending(p)).toBeVisible();
      await expect(region(p).getByRole("button", { name: /保存する|再試行/ })).toHaveCount(0);
      assert.equal(calls.length, 1);
      if (!route.startsWith("lost-")) assert.equal(await stored(a), before);
    }
    assert.deepEqual(errors, []);
    return calls.length === 1 ? "held" : "repeat";
  } finally {
    await ctx.close();
  }
}
export async function runPaths(browser, root) {
  const u = new URL(root);
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.pathname, "/screen-spec/viewer/");
  let repeats = 0,
    errors = 0;
  await Promise.all(
    [1280, 320].map(async (width) => {
      for (const route of [...controls, ...risks]) {
        try {
          const result = await attempt(browser, root, width, route);
          console.log(width, route, result);
          if (result === "repeat") repeats++;
        } catch (e) {
          errors++;
          console.error(width, route, "INCONCLUSIVE", e.message.slice(0, 180));
        }
      }
    }),
  );
  console.log({ repeats, errors });
  if (errors) process.exitCode = 2;
  else if (repeats) process.exitCode = 1;
}
