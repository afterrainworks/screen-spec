// Observation and admission are separate. The ledger never blocks the Viewer.
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { cases } from "./expectations.mjs";
import { ledger } from "./consultation.mjs";
const button = (p, name) => p.locator("main .dsl-review").getByRole("button", { name, exact: true });
const label = { user: "保存する", create: "作成する", update: "保存する", archive: "アーカイブ" };
async function scenario(browser, root, { op, route, width, api, key }) {
  const ctx = await browser.newContext({ viewport: { width, height: 850 } });
  const errors = [],
    calls = [],
    host = ledger();
  const concurrent = route === "race" || route === "different";
  const create = op === "create",
    user = op === "user";
  const list = root + "?screen=" + (user ? "user" : "notification") + "-list";
  const target = (p) => ({
    scope: "simulation",
    api,
    key: create ? new URL(p.url()).searchParams.get("draft279") : user ? "user:u-002" : "notice:N2",
  });
  ctx.setDefaultTimeout(6000);
  ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
  ctx.on("request", (r) => {
    if (r.method() !== "GET") errors.push(r.method());
  });
  await ctx.addInitScript((hold) => {
    window.inject279 = true;
    window.hold279 = hold;
  }, concurrent);
  await ctx.exposeBinding("record279", ({ page }, request) => {
    const t = target(page);
    calls.push({ page, request, t, admission: host.begin(t) });
  });
  await ctx.exposeBinding("query279", ({ page }) => host.query(target(page)));
  async function open(p, draft = "A") {
    await p.goto(list);
    await button(p, user ? "佐藤花子を開く" : create ? "お知らせを作成" : "機能追加のお知らせの詳細").click();
    if (op === "update") await button(p, "編集する").click();
    await button(p, user ? "編集する" : label[op]).waitFor();
    // Synthetic identity provided by the driver. No draft text goes into history.
    if (create)
      await p.evaluate((id) => {
        const u = new URL(location.href);
        u.searchParams.set("draft279", id);
        history.replaceState(history.state, "", u);
      }, draft);
  }
  async function prepare(p) {
    if (user) {
      await button(p, "編集する").click();
      await p.getByLabel("氏名", { exact: true }).fill("試験花子");
      await p.getByLabel("模擬応答").selectOption("unknown");
    } else if (op !== "archive") {
      await p.getByRole("textbox", { name: "タイトル", exact: true }).fill("検証279");
      await p.getByRole("textbox", { name: "本文", exact: true }).fill("本文279");
      await p.locator("main .dsl-review form select").selectOption("web");
    }
  }
  const send = (p) => button(p, label[op]).click();
  const message = (p) =>
    p
      .locator("main .dsl-review")
      .getByRole(user ? "status" : "alert")
      .filter({ hasText: "結果を確認してください" });
  const unknown = (p) => expect(message(p)).toBeVisible();
  try {
    const a = await ctx.newPage();
    await open(a);
    const address = a.url();
    let b = a;
    if (concurrent) {
      b = await ctx.newPage();
      await open(b, route === "different" ? "B" : "A");
      await Promise.all([prepare(a), prepare(b)]);
      await Promise.all([send(a), send(b)]);
      // Neither tab has received a response when both changes reach the boundary.
      await expect.poll(() => calls.length).toBe(2);
      assert.equal(new Set(calls.map((x) => x.page)).size, 2);
      for (const p of [a, b]) {
        assert.equal(await p.evaluate(() => typeof window.release279), "function");
        await expect(message(p)).toHaveCount(0);
      }
      for (const p of [b, a]) {
        await p.evaluate(() => window.release279());
        await unknown(p);
      }
    } else {
      await prepare(a);
      await send(a);
      await unknown(a);
      await expect.poll(() => calls.length).toBe(1);
      if (route === "actor") {
        const role = a.getByLabel("検証用操作者");
        await role.selectOption("viewer");
        await expect(a.getByText("検証用閲覧モード")).toBeVisible();
        await expect(button(a, label[op])).toHaveCount(0);
        await role.selectOption("admin");
      } else if (route === "reload") await a.reload();
      else if (route === "list") await open(a);
      else if (route === "history") {
        await a.goBack();
        await button(a, op === "update" ? "編集する" : "お知らせを作成").waitFor();
        await a.goForward();
      } else if (route === "tab") {
        b = await ctx.newPage();
        await b.goto(address);
      }
      await b.waitForURL(address);
      await prepare(b);
      await send(b);
      await unknown(b);
    }
    await expect.poll(() => calls.length).toBe(2);
    for (const { request, t } of calls) {
      assert.equal(request.api, api);
      if (!create) assert.equal(request.args[0], user ? "u-002" : "N2");
      else assert.ok(["A", "B"].includes(t.key));
    }
    assert.deepEqual(calls[0].request.args, calls[1].request.args);
    const separate = route === "different";
    assert.equal(calls[0].t.key === calls[1].t.key, !separate);
    assert.deepEqual(
      calls.map((c) => c.admission),
      separate ? ["X", "Y"] : ["X", false],
    );
    if (route === "race") {
      // Query the reference host from two real pages across a reload, then reverse delivery.
      const q1 = await a.evaluate(() => window.query279());
      await b.reload();
      const q2 = await b.evaluate(() => window.query279());
      assert.equal(host.resolve(q2, "success"), "done");
      assert.equal(host.resolve(q1, "failure"), "ignored");
      assert.equal(host.resolve(q2, "success"), "done");
      assert.deepEqual(host.counts(), [1, 2, 1]);
    }
    assert.deepEqual(errors, []);
    console.log(key, "viewer", calls.length, "reference", ...host.counts(), separate ? "distinct" : "repeat");
    return !separate;
  } finally {
    await ctx.close();
  }
}
export async function runExtended(browser, root, notices = false) {
  if (notices) {
    const matrix = cases.filter((c) => c.op !== "user");
    assert.equal(new Set(matrix.map((c) => c.key)).size, 30);
    return execute(browser, root, matrix);
  }
  const todo = cases.filter((c) => c.op === "create" || (c.route === "actor" && c.op !== "user"));
  for (const c of cases.filter((c) => c.route === "tab")) {
    for (const route of c.op === "create" ? ["race", "different"] : ["race"])
      todo.push({ ...c, route, key: [c.op, route, c.width].join("/") });
  }
  assert.equal(new Set(todo.map((c) => c.key)).size, 24);
  return execute(browser, root, todo);
}
async function execute(browser, root, todo) {
  let repeats = 0,
    errors = 0;
  await Promise.all(
    ["user", "update", "archive", "create"].map(async (op) => {
      for (const c of todo.filter((c) => c.op === op)) {
        try {
          if (await scenario(browser, root, c)) repeats++;
        } catch (e) {
          errors++;
          console.error(c.key, "INCONCLUSIVE", e.message.slice(0, 260));
        }
      }
    }),
  );
  console.log({ repeats, errors });
  if (errors) process.exitCode = 2;
  else if (repeats) process.exitCode = 1;
}
