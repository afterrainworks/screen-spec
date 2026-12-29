// From the project root, after node next/team.node-test.mjs --fixture
// CHROMIUM_BIN=/path/to/chromium node --test next/acceptance.node-test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { DatabaseSync, backup } from "node:sqlite";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const purpose = (page) => page.getByRole("textbox", { name: "目的" });
const names = ["", "顧客検索", "顧客登録", "顧客編集", "顧客確認", "登録完了"];

async function startTeam(t) {
  const dir = await mkdtemp(join(tmpdir(), "screen-spec-"));
  let server;
  t.after(async () => {
    if (server && server.exitCode === null && server.signalCode === null && server.pid) {
      const stopped = once(server, "exit");
      server.kill();
      await stopped;
    }
    await rm(dir, { recursive: true, force: true });
  });
  const config = JSON.parse(await readFile(new URL("../fixture.json", import.meta.url), "utf8"));
  config.database = join(dir, "fixture.sqlite");
  const db = new DatabaseSync(new URL("../fixture.sqlite", import.meta.url), { readOnly: true });
  try {
    await backup(db, config.database);
  } finally {
    db.close();
  }
  const file = join(dir, "fixture.json");
  await writeFile(file, JSON.stringify(config), { mode: 0o600 });
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  server = spawn(process.execPath, ["npm/bin/team.mjs", file, String(port)], {
    cwd: new URL("./", import.meta.url),
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.once("exit", (code) => reject(new Error("Team server exited: " + code)));
    server.stdout.once("data", resolve);
  });
  return "http://127.0.0.1:" + port;
}

async function openScreen(page, n, touch = false) {
  const id = "S" + String(n).padStart(3, "0");
  await page.getByRole("textbox", { name: /画面名・ID/ }).fill(id);
  const entry = button(page, names[n] || "注文管理 " + n);
  if (touch) await entry.tap();
  else await entry.click();
  await purpose(page).waitFor();
}

async function mobileWidth(page) {
  const dimensions = await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth]);
  assert.deepEqual(dimensions, [390, 390]);
}

test("Screen Spec 共同運用", { timeout: 240000 }, async (t) => {
  const url = await startTeam(t);
  const browser = await chromium.launch({
    args: ["--disable-gpu"],
    executablePath: process.env.CHROMIUM_BIN || undefined,
  });
  t.after(() => browser.close());
  const errors = [];
  async function login(user, options = {}) {
    const page = await browser.newPage(options);
    page.on("pageerror", (error) => errors.push([user, error.message]));
    await page.goto(url);
    await page.getByLabel("ユーザー名").fill(user);
    await page.getByLabel("パスワード").fill("Demo-only-25!");
    await button(page, "ログイン").click();
    await page.getByRole("heading", { name: "画面台帳" }).waitFor();
    return page;
  }
  const editors = await Promise.all(
    Array.from({ length: 20 }, (_, i) => login("d" + String(i + 1).padStart(2, "0"))),
  );
  await t.test("20人 × 各9画面を並行編集し再読込後の値を照合", async (t) => {
    const times = [];
    const results = await Promise.allSettled(
      editors.map(async (page, i) => {
        for (let n = i + 1; n <= 180; n += 20) {
          const start = performance.now();
          await openScreen(page, n);
          const value = "受入 " + n;
          await purpose(page).fill(value);
          await purpose(page).press("Tab");
          await button(page, "画面台帳").click();
          await page.reload();
          await openScreen(page, n);
          assert.equal(await purpose(page).inputValue(), value, "screen " + n);
          times.push(performance.now() - start);
          await button(page, "画面台帳").click();
        }
      }),
    );
    t.diagnostic(
      times.length +
        "/180 一致、検索から再照合までのp95 " +
        Math.round(times.sort((a, b) => a - b)[170]) +
        " ms",
    );
    for (const result of results) if (result.status === "rejected") throw result.reason;
    assert.equal(times.length, 180);
  });
  await Promise.all(editors.slice(1).map((page) => page.close()));
  await t.test("390px 閲覧者に他者更新が自動反映され、台帳・項目へ移動できる", async (t) => {
    const mobile = await login("reader", {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await mobileWidth(mobile);
    await openScreen(mobile, 1, true);
    await mobileWidth(mobile);
    assert.equal(await purpose(mobile).isEditable(), false);
    assert.equal(await purpose(mobile).inputValue(), "受入 1");
    const editor = editors[0];
    await openScreen(editor, 1);
    await purpose(editor).fill("自動反映確認");
    const start = performance.now();
    await purpose(editor).press("Tab");
    await expect(purpose(mobile)).toHaveValue("自動反映確認", { timeout: 20000 });
    t.diagnostic("Tabから自動反映の検出まで " + Math.round(performance.now() - start) + " ms");
    assert.equal(await purpose(mobile).isEditable(), false);
    await button(mobile, "画面台帳").tap();
    await openScreen(mobile, 180, true);
    await mobile.getByLabel("表示内容").selectOption({ label: "項目" });
    await mobile.getByRole("textbox", { name: /項目名・ID/ }).fill("F253");
    await mobile.getByText("F253", { exact: true }).first().waitFor();
    await mobileWidth(mobile);
    await button(mobile, "画面台帳").tap();
    await button(mobile, "ログアウト").tap();
    await button(mobile, "ログイン").waitFor();
    await mobile.reload();
    await button(mobile, "ログイン").waitFor();
  });
  assert.deepEqual(errors, []);
});
