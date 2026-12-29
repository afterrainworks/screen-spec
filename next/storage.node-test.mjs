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
