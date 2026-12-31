import { BUILD } from "./storage/editor-src/release.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, scryptSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
test("保存失敗・再起動・応答喪失・版競合・権限と画面幅", { timeout: 90000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "recovery-")),
    file = join(dir, "config.json");
  const pass = randomBytes(16).toString("hex");
  const users = ["a", "b", "r", "review"].map((user) => {
    const salt = randomBytes(16).toString("hex");
    return {
      user,
      role: user === "review" ? "reviewer" : user === "r" ? "reader" : "designer",
      project: "EC",
      passwordHash: salt + ":" + scryptSync(pass, salt, 32).toString("hex"),
    };
  });
  const config = () => writeFileSync(file, JSON.stringify({ database: "test.sqlite", users }));
  config();
  const child = spawn(process.execPath, ["next/npm/bin/team.mjs", file, "0", "--init"]);
  let context;
  const launch = async (width) => {
    context = await chromium.launchPersistentContext(join(dir, "profile"), {
      executablePath: process.env.CHROMIUM_BIN,
      viewport: { width, height: 840 },
      userAgent: width < 500 ? "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" : undefined,
      isMobile: width < 500,
      hasTouch: width < 500,
    });
    context.setDefaultTimeout(6000);
    return context.pages()[0];
  };
  t.after(async () => {
    await context?.close();
    child.kill();
    rmSync(dir, { force: true, recursive: true });
  });
  const url = String((await once(child.stdout, "data"))[0]).trim();
  let p = await launch(1366);

  const btn = (name) => p.getByRole("button", { name, exact: true });
  async function login(user) {
    await p.goto(url);
    await p.getByLabel("ユーザー名").fill(user);
    await p.getByLabel("パスワード").fill(pass);
    await btn("ログイン").click();
    await p.getByRole("heading", { name: "画面台帳" }).waitFor();
  }
  const purpose = () => p.getByRole("textbox", { name: "目的", exact: true });
  const saved = () => p.getByText("共有保存", { exact: true }).waitFor();
  const db = new DatabaseSync(join(dir, "test.sqlite"), { readOnly: true });
  t.after(() => db.close());
  const count = () => db.prepare("SELECT count(*) n FROM revisions").get().n;
  const current = () =>
    JSON.parse(db.prepare("SELECT body FROM revisions ORDER BY seq DESC LIMIT 1").get().body);
  async function layout() {
    const x = await p.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      small: [...document.querySelectorAll("input,textarea,select")]
        .filter((e) => e.offsetWidth && parseFloat(getComputedStyle(e).fontSize) < 16)
        .map((e) => e.getAttribute("aria-label")),
    }));
    console.log(x);
    assert.ok(x.scroll <= x.width);
    if (x.width < 500) assert.equal(x.small.length, 0);
  }
  await login("a");
  await btn("画面を作成").click();
  await p.locator("[name=title]").fill("配送先編集");
  await btn("作成").click();
  await purpose().waitFor();
  await saved();
  await layout();
  await purpose().pressSequentially("abcdefghijklmnop", { delay: 25 });
  await saved();
  assert.equal(current().d.purpose, "abcdefghijklmnop");
  const base = count();
  let lost = 0;
  await p.route("**/api/rows", async (route) => {
    if (route.request().method() === "PUT" && !lost++) {
      await route.fetch();
      return route.abort();
    }
    return route.continue();
  });

  await purpose().fill("応答喪失");
  await saved();
  assert.equal(count(), base + 1);
  assert.equal(current().d.purpose, "応答喪失");
  await p.unrouteAll();
  await p.route("**/api/rows", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.continue(),
  );
  await purpose().fill("要復旧");
  await p.getByText("保存停止", { exact: true }).waitFor();
  assert.equal(current().d.purpose, "応答喪失");
  const raw = await p.evaluate(
    () => Object.entries(localStorage).find(([k]) => k.startsWith("ss:pending:"))?.[1],
  );
  assert.ok(raw && !raw.includes("要復旧") && JSON.parse(raw).sealed);
  await p.evaluate(async () => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("ss:pending:"));
    const bad = key + "-bad";
    localStorage.setItem(bad, localStorage.getItem(key));
    const expired = key + "-expired";
    const { secret } = await (
      await fetch("/api/draft-key", { headers: { "X-Screen-User": "a", "X-Screen-Project": "EC" } })
    ).json();
    const k = await crypto.subtle.importKey(
      "raw",
      Uint8Array.from(atob(secret), (c) => c.charCodeAt(0)),
      "AES-GCM",
      false,
      ["encrypt"],
    );
    const iv = crypto.getRandomValues(new Uint8Array(12)),
      e = new TextEncoder();
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: e.encode(expired) },
      k,
      e.encode(JSON.stringify({ row: { d: {} }, at: 1 })),
    );
    localStorage.setItem(
      expired,
      JSON.stringify({
        iv: btoa(String.fromCharCode(...iv)),
        sealed: btoa(String.fromCharCode(...new Uint8Array(data))),
      }),
    );
  });
  await context.close();
  p = await launch(390);
  await login("b");
  assert.equal(await btn("下書きを復旧").count(), 0);
  await btn("ログアウト").click();
  await p.getByLabel("ユーザー名").waitFor();
  await login("a");
  await layout();
  p.once("dialog", (d) => d.accept());
  await btn("下書きを復旧").waitFor();
  assert.deepEqual(
    await p.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith("-expired"))),
    [],
  );
  assert.ok(await p.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith("-bad"))));
  await btn("下書きを復旧").click();
  await saved();
  assert.equal(current().d.purpose, "要復旧");
  await btn("配送先編集").click();
  await layout();
  // Chromium with an iPhone UA. This does not substitute for a physical Safari keyboard.
  const beforeIme = count();
  await purpose().focus();
  await purpose().dispatchEvent("compositionstart");
  await purpose().fill("はいそう");
  await p.getByText("変換中・未保存").waitFor();
  await p.waitForTimeout(5100);
  assert.equal(count(), beforeIme);
  await purpose().fill("配送完了");
  await purpose().dispatchEvent("compositionend");
  await p.getByText("編集中・未保存").waitFor();
  await p.waitForTimeout(1400);
  assert.equal(count(), beforeIme);
  await layout();
  await btn("入力完了").click();
  await saved();
  assert.equal(count(), beforeIme + 1);
  assert.equal(current().d.purpose, "配送完了");
  const other = await context.newPage();
  await other.goto(url);
  await other.getByRole("button", { name: "配送先編集" }).click();
  await purpose().fill("確定値");
  assert.equal(await purpose().inputValue(), "確定値");
  await btn("入力完了").click();
  await saved();
  await other.getByRole("textbox", { name: "目的", exact: true }).fill("後発");
  assert.equal(await other.getByRole("textbox", { name: "目的", exact: true }).inputValue(), "後発");
  await other.getByRole("button", { name: "入力完了" }).click();
  await other.getByText("保存停止", { exact: true }).waitFor();
  await other.getByRole("button", { name: "最新版を読み込む" }).click();
  await other.getByText(/版が異なるため/).waitFor();
  assert.equal(await other.getByRole("button", { name: "下書きを復旧" }).count(), 0);
  assert.equal(current().d.purpose, "確定値");
  await other.close();
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await p.route("**/api/rows", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.continue(),
  );
  await purpose().fill("二重障害");
  await btn("入力完了").click();
  await p.getByText(/退避にも失敗/).waitFor();
  const dl = p.waitForEvent("download");
  await btn("入力をJSONで保存").click();
  assert.match((await dl).suggestedFilename(), /draft.json/);
  assert.equal(current().d.purpose, "確定値");
  await context.close();
  p = await launch(1366);
  await login("a");
  await p.evaluate(async (build) => {
    const send = async (path, body) => {
      const res = await fetch("/api/" + path, {
        method: body ? "PUT" : "GET",
        headers: {
          "X-Screen-Build": build,
          "Content-Type": "application/json",
          "X-Screen-User": "a",
          "X-Screen-Project": "EC",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw Error(path + " " + res.status);
      return res.json();
    };
    const [row] = await send("rows"),
      key = crypto.randomUUID();
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 128;
    canvas.getContext("2d").fillText("Name", 16, 20);
    await send("images", { key, value: canvas.toDataURL() });
    Object.assign(row.d, {
      event: "保存",
      when: "押下",
      owner: "a",
      permission: "管理者",
      success: "完了",
      fail: "再試行",
      test: "正常",
      to: "完了",
      fields: [["F001", "氏名", "担当者入力", "任意", "DISPLAY_ONLY"]],
      names: { F001: "氏名" },
      pages: [{ key, w: 360, h: 128, boxes: { F001: [5, 5, 70, 30] } }],
    });
    await send("rows", { row, requestId: crypto.randomUUID() });
  }, BUILD);
  await p.reload();
  await btn("配送先編集").click();
  await btn("レビュー").click();
  await btn("レビューに提出").click();
  await p.getByText("レビュー担当者の確認待ちです。").waitFor();
  await btn("ログアウト").click();
  await p.getByLabel("ユーザー名").waitFor();
  await login("review");
  await btn("配送先編集").click();
  await btn("レビュー").click();
  await p.getByLabel("確認結果・差戻し理由").fill("問題なし");
  await btn("承認を確定").click();
  await p.getByText(/レビュー担当.*review/).waitFor();
  assert.equal(current().d.approvedBy, "review");
  await btn("承認版 v1").click();
  const fileEvent = p.waitForEvent("download");
  await btn("HTMLを取得").click();
  const html = await fileEvent;
  assert.match(html.suggestedFilename(), /S001-v1/);
  await btn("ログアウト").click();
  await p.getByLabel("ユーザー名").waitFor();
  await login("a");
  await btn("配送先編集").click();
  await btn("改訂を開始").click();
  await p.getByText("作業版 v2").waitFor();
  assert.equal(current().approved.length, 1);
  users[0].disabled = true;
  config();
  await p.getByLabel("ユーザー名").waitFor({ timeout: 11000 });
});
