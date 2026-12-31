// Run from repository root after building next/npm: node --test next/storage.node-test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chromium } from "@playwright/test";

test("independent screens stay editable while stale tabs stop saving", { timeout: 30000 }, async (t) => {
  const port = process.env.TEST_PORT || "4389";
  const server = spawn(process.execPath, ["next/npm/bin/web.mjs", "--port", port]);
  t.after(() => server.kill());
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("server exited");
    }),
  ]);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
  t.after(() => browser.close());
  const context = await browser.newContext({
    viewport: { width: Number(process.env.TEST_WIDTH || 1280), height: 830 },
  });
  context.setDefaultTimeout(4500);
  const url = "http://127.0.0.1:" + port;
  async function create(name) {
    const page = await context.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "画面を作成" }).click();
    await page.locator("input[name=title]").fill(name);
    await page.getByRole("button", { name: "作成", exact: true }).click();
    await page.getByRole("heading", { name }).waitFor();
    return page;
  }
  const a = await create("顧客検索");
  await a.evaluate(() =>
    window.addEventListener("storage", () => (document.body.dataset.synced = "yes"), { once: true }),
  );
  const b = await create("顧客登録");
  await a.locator('body[data-synced="yes"]').waitFor();
  assert.equal(await a.getByLabel("画面名", { exact: true }).isEditable(), true);
  await a.getByLabel("設計担当").fill("佐藤");
  await a.getByRole("button", { name: "画面台帳" }).click();
  await a.getByText("顧客登録", { exact: true }).first().click();
  await b.getByLabel("設計担当").fill("田中");
  await a.getByText("保存停止", { exact: true }).waitFor();
  assert.equal(await a.getByLabel("設計担当").isEditable(), false);
  await a.reload();
  await a.getByText("顧客検索", { exact: true }).first().click();
  assert.equal(await a.getByLabel("設計担当").inputValue(), "佐藤");
  await a.evaluate(() => window.localStorage.clear());
  await b.getByText("保存停止", { exact: true }).waitFor();
});

test(
  "packed CLI: browser rollback, SQLite restart, stale sessions and project isolation",
  { timeout: 90000 },
  async (t) => {
    const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { execFileSync } = await import("node:child_process");
    const root = mkdtempSync(join(tmpdir(), "screen-local-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const archive = execFileSync(
      "npm",
      ["pack", "--ignore-scripts", "--silent", "--pack-destination", root],
      { cwd: "next/npm", encoding: "utf8" },
    ).trim();
    execFileSync(
      "npm",
      ["install", "--offline", "--no-audit", "--ignore-scripts", "--no-fund", join(root, archive)],
      { cwd: root },
    );
    const bin = join(root, "node_modules/.bin/screen-spec-web");
    const port = "4398",
      url = "http://127.0.0.1:" + port;
    const env = { ...process.env, HOME: root };
    const start = async (project, storage) => {
      const cp = spawn(
        process.execPath,
        [bin, "--port", port, "--project", project, ...(storage ? ["--storage", storage] : [])],
        { env, cwd: root },
      );
      t.after(() => cp.kill());
      await Promise.race([
        once(cp.stdout, "data"),
        once(cp, "exit").then(() => {
          throw Error("起動失敗");
        }),
      ]);
      return async () => {
        cp.kill();
        await once(cp, "exit");
      };
    };
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    async function create(title) {
      await page.goto(url);
      await page.getByRole("button", { name: "画面を作成" }).click();
      await page.locator("input[name=title]").fill(title);
      await page.getByRole("button", { name: "作成", exact: true }).click();
      await page.getByRole("heading", { name: title }).waitFor();
      await page
        .locator("span.save")
        .filter({ hasText: /ブラウザ保存|端末保存|SQLite保存/ })
        .waitFor();
    }
    let stop = await start("A");
    await create("既存の設計");
    async function attach() {
      const png = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 64;
        canvas.getContext("2d").fillRect(2, 2, 30, 30);
        return canvas.toDataURL().split(",")[1];
      });
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "画像を登録" }).click();
      await (
        await chooser
      ).setFiles({ name: "screen.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
      await page.locator("img[alt*='画像 1']").waitFor();
      await page
        .locator("span.save")
        .filter({ hasText: /ブラウザ保存|SQLite保存/ })
        .waitFor();
      return page.locator("img[alt*='画像 1']").getAttribute("src");
    }
    const browserImage = await attach();
    const before = await page.evaluate(() => JSON.stringify(localStorage));
    const { createHash } = await import("node:crypto");
    const scope = createHash("sha256")
      .update(root + "\0A")
      .digest("hex");
    assert.ok(JSON.parse(before)["screen-spec-v1:" + scope]);
    await stop();
    stop = await start("A", "sqlite");
    await create("SQLiteの設計");
    const sqliteImage = await attach();
    const token = () => page.locator("meta[name=sqlite]").getAttribute("content");
    const old = await token();
    const api = async (path, data, key = activeToken) => {
      const res = await fetch(url + "/api/" + path, {
        method: data ? "PUT" : "GET",
        headers: { "X-Screen-Local": key, Origin: url, "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      return [res.status, await res.json()];
    };
    let activeToken = old;
    const first = (await api("rows"))[1][0];
    assert.equal(first.d.title, "SQLiteの設計");
    assert.equal((await api("images?key=" + first.d.pages[0].key))[1].value, sqliteImage);
    const value =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const key = "11223344-5566-4788-99aa-112233445566";
    assert.equal((await api("images", { key, value }))[0], 200);
    const expected = [];
    for (let i = 1; i <= 180; i++) {
      const id = "S" + String(i).padStart(3, "0");
      const d = {
        ...first.d,
        id,
        title: "案件A" + id,
        fields: [["F1", "氏名"]],
        event: "入力" + id,
        pages: [{ key, w: 1, h: 1, boxes: { F1: [0, 0, 1, 1] } }],
      };
      const row = {
        ...first,
        id,
        d,
        approved: [{ ...d, title: "承認" + id }],
        rev: id === first.id ? first.rev : 0,
      };
      const [status, saved] = await api("rows", { row });
      assert.equal(status, 200);
      expected.push({ ...row, rev: row.rev + 1 });
      assert.deepEqual(saved, expected.at(-1));
    }
    assert.equal((await api("rows", { row: first }))[0], 409);
    const writes = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        api("rows", { row: { ...expected[0], d: { ...expected[0].d, owner: "担当" + i } } }),
      ),
    );
    assert.equal(writes.filter(([status]) => status === 409).length, 19);
    assert.equal(writes.filter(([status]) => status === 200).length, 1);
    expected[0] = writes.find(([status]) => status === 200)[1];
    assert.equal((await fetch(url + "/api/rows")).status, 403);
    assert.equal(
      (await fetch(url + "/api/rows", { headers: { Origin: "https://example.org", "X-Screen-Local": old } }))
        .status,
      403,
    );
    await stop();
    stop = await start("B", "sqlite");
    assert.equal((await api("rows", { row: first }, old))[0], 403);
    await create("案件B");
    activeToken = await token();
    assert.deepEqual(
      (await api("rows"))[1].map((r) => r.d.title),
      ["案件B"],
    );
    assert.equal((await api("images?key=" + key))[0], 404);
    await stop();
    stop = await start("A", "sqlite");
    await page.goto(url);
    activeToken = await token();
    assert.deepEqual((await api("rows"))[1], expected);
    assert.equal((await api("images?key=" + key))[1].value, value);
    await page.getByText("案件AS180", { exact: true }).first().waitFor();
    await page.getByText("案件AS180", { exact: true }).first().click();
    await page.route("**/api/rows", (route) => route.abort());
    await page.getByLabel("設計担当").fill("切断時の入力");
    await page.getByText("保存停止", { exact: true }).waitFor();
    await page.getByRole("alert").filter({ hasText: "未保存" }).waitFor();
    assert.deepEqual((await api("rows"))[1], expected);
    await page.reload();
    await page.getByRole("alert").filter({ hasText: "SQLiteを読み込めません" }).waitFor();
    await page.unroute("**/api/rows");
    await stop();
    stop = await start("A", "browser");
    await page.goto(url);
    await page.getByText("既存の設計", { exact: true }).first().waitFor();
    await page.getByText("既存の設計", { exact: true }).first().click();
    const restored = page.locator("img[alt*='画像 1']");
    await restored.waitFor();
    assert.equal(await restored.getAttribute("src"), browserImage);
    const after = await page.evaluate(() => ({ ...localStorage }));
    for (const [k, v] of Object.entries(JSON.parse(before))) assert.equal(after[k], v);
    assert.equal(Object.keys(after).filter((k) => k.startsWith("screen-spec-v1:")).length, 1);
    assert.equal(await page.getByText("切断時の入力").count(), 0);
    await stop();
    const blocked = join(root, "not-a-directory");
    writeFileSync(blocked, "blocked");
    assert.throws(
      () =>
        execFileSync(process.execPath, [bin, "--storage", "sqlite"], {
          cwd: root,
          env: { ...env, HOME: blocked },
          timeout: 3000,
          stdio: "pipe",
        }),
      { status: 1 },
    );
    assert.throws(
      () =>
        execFileSync(process.execPath, [bin, "--storage", "invalid"], {
          cwd: root,
          env,
          timeout: 2000,
          stdio: "pipe",
        }),
      { status: 2 },
    );
  },
);
