// Run after pnpm --filter @screen-spec/viewer build. Never serve the instrumented build publicly.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chromium, expect } from "@playwright/test";
import { cases, judge } from "./expectations.mjs";
import { checkGuidance, guidanceCases } from "./guidance.mjs";
if (process.argv.filter((x) => ["--guidance", "--notices", "--extended", "--paths"].includes(x)).length > 1)
  throw new Error("Select a single observation mode");
const guidance = process.argv.includes("--guidance");
const notices = process.argv.includes("--notices");
const paths = process.argv.includes("--paths");
const extended = notices || process.argv.includes("--extended");
const root = fileURLToPath(new URL("../../../apps/viewer/", import.meta.url));
const outDir = await mkdtemp(join(tmpdir(), "screen-279-"));
const config = {
  root,
  base: paths ? "/screen-spec/viewer/" : "/",
  logLevel: "error",
  build: { outDir, emptyOutDir: true },
};
const hit = new Set();
const probe = {
  name: "observe-279",
  enforce: "pre",
  transform(code, id) {
    function after(marker, script) {
      assert.equal(code.split(marker).length, 2, marker);
      hit.add(marker);
      code = code.replace(marker, marker + "\n" + script);
    }
    if (id.endsWith("/src/UserReview.tsx")) {
      after(
        "const [request] = out;",
        `window.record279(request)
 if(window.hold279){window.release279=()=>{session.reply(request.id,{kind:"unknown"});refresh(session.snapshot())};return}`,
      );
    } else if (id.endsWith("/src/NotificationReview.tsx")) {
      if (extended)
        after(
          "export function NotificationReview({ ir }: { ir: ScreenIr }) {",
          `
      const [role,setRole]=useState('admin')
      return <><select aria-label="検証用操作者" value={role} onChange={e=>setRole(e.target.value)}>
       <option value="admin">admin</option><option value="viewer">viewer</option></select>
       {role==='admin'?<ProbeNotice ir={ir}/>:<p>検証用閲覧モード</p>}</>
      }
      function ProbeNotice({ir}){
      `,
        );
      after(
        "const wire = notificationRequest(request, now);",
        `
   window.record279(request)
   if(window.inject279){
    const respond=()=>{rt.reply(request.id,{kind:"unknown"})
    setSnapshot(rt.snapshot())
    setError(rt.snapshot().messages.at(-1))}
    if(window.hold279)window.release279=respond;else respond()
    return
   }`,
      );
      after(
        "if (!rt || !output || !output[0]) return;",
        `
   window.record279(output[0])
   if(window.inject279){
    const respond=()=>{rt.reply(output[0].id,{kind:"unknown"})
    setError(rt.snapshot().messages.at(-1))}
    if(window.hold279)window.release279=respond;else respond()
    return
   }`,
      );
    } else return;
    return code;
  },
};
const button = (p, name) => p.locator("main .dsl-review").getByRole("button", { name, exact: true });
async function observe(browser, url, c) {
  const ctx = await browser.newContext({ viewport: { width: c.width, height: 850 } });
  try {
    const requests = [],
      errors = [];
    ctx.setDefaultTimeout(7500);
    ctx.on("request", (r) => {
      if (r.method() !== "GET") errors.push(r.method());
    });
    ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
    if (guidance) await ctx.exposeFunction("flush279", () => true);
    await ctx.exposeFunction("record279", (r) => requests.push(r));
    await ctx.addInitScript(() => {
      window.inject279 = true;
    });
    let p = await ctx.newPage();
    const user = c.op === "user",
      archive = c.op === "archive",
      create = c.op === "create";
    const list = url + "?screen=" + (user ? "user" : "notification") + "-list";
    async function open() {
      await button(
        p,
        user ? "佐藤花子を開く" : create ? "お知らせを作成" : "機能追加のお知らせの詳細",
      ).click();
      if (c.op === "update") await button(p, "編集する").click();
      await button(
        p,
        user ? "編集する" : archive ? "アーカイブ" : create ? "作成する" : "保存する",
      ).waitFor();
    }
    const message = user
      ? "更新結果を確認してください"
      : archive
        ? "アーカイブの結果を確認してください"
        : "保存結果を確認してください";
    const warning = () =>
      p
        .locator("main .dsl-review")
        .getByRole(user ? "status" : "alert")
        .filter({ hasText: message })
        .first();
    async function submit() {
      if (user) {
        await button(p, "編集する").click();
        await p.getByLabel("氏名", { exact: true }).fill("試験花子");
        await p.getByLabel("模擬応答").selectOption("unknown");
      } else if (!archive) {
        await p.getByRole("textbox", { name: "タイトル", exact: true }).fill("検証279");
        await p.getByRole("textbox", { name: "本文", exact: true }).fill("本文279");
        await p.locator("main .dsl-review form select").selectOption("web");
      }
      await button(p, archive ? "アーカイブ" : create ? "作成する" : "保存する").click();
      await expect(warning()).toBeVisible();
    }
    await p.goto(list);
    await open();
    const target = p.url();
    await submit();
    await expect.poll(() => requests.length).toBe(1);
    assert.equal(requests[0].api, c.api);
    if (!create) assert.equal(requests[0].args[0], user ? "u-002" : "N2");
    if (guidance && c.route !== "immediate") {
      await p.getByRole("button", { name: "設計を見る", exact: true }).click();
      const back = p.getByRole("button", { name: "操作を試す", exact: true });
      await expect(back).toBeVisible();
      if (c.route === "design-reload") await p.reload();
      await back.click();
    } else if (c.route === "actor") {
      if (!user && (await p.locator("main .dsl-review").getByLabel("操作者").count()) === 0) {
        process.exitCode = 1;
        return "unsupported-actor";
      }
      await p.getByLabel("操作者").selectOption("viewer");
      await p.getByLabel("操作者").selectOption("admin");
    } else if (c.route === "reload") await p.reload();
    else if (c.route === "list") {
      if (user) await p.locator("main .dsl-review").getByText("一覧へ戻る", { exact: true }).click();
      else await p.goto(list);
      await open();
    } else if (c.route === "tab") {
      p = await ctx.newPage();
      await p.goto(target);
    } else if (c.route === "history") {
      await p.goBack();
      await p.waitForURL(c.op === "update" ? /screen=notification-detail/ : /screen=.*-list/);
      await p.goForward();
    }
    await p.waitForURL(target);
    const ui = p.locator("main .dsl-review");
    await ui.waitFor();
    await ui
      .getByRole(user ? "status" : "alert")
      .filter({ hasText: "結果を確認してください" })
      .or(button(p, user ? "編集する" : archive ? "アーカイブ" : create ? "作成する" : "保存する"))
      .first()
      .waitFor();
    const pending = await warning().isVisible();
    const action = button(p, user ? "編集する" : archive ? "アーカイブ" : create ? "作成する" : "保存する");
    const enabled = (await action.isVisible()) && (await action.isEnabled());
    if (enabled) {
      if (guidance && pending) await action.click();
      else await submit();
      if (!guidance) await expect.poll(() => requests.length).toBeGreaterThan(1);
    }
    if (guidance) await p.evaluate(() => window.flush279());
    assert.deepEqual(errors, []);
    for (const r of requests.slice(1)) {
      assert.equal(r.api, c.api);
      assert.deepEqual(r.args, requests[0].args);
    }
    if (guidance) {
      const after = await warning().isVisible();
      const failures = checkGuidance({ writes: requests.length, before: pending, enabled, after });
      if (failures.length) process.exitCode ||= 1;
      return [requests.length, ...(failures.length ? failures : ["held"])].join(" ");
    }
    const verdict = judge(c, { writes: requests.length, pending });
    if (verdict !== "held" || !user) process.exitCode = 1;
    if (user) return verdict;
    if (create) return requests.length > 1 ? "same-input-no-draft-id" : "unverified-draft";
    return "injected-" + verdict;
  } finally {
    await ctx.close();
  }
}
let server, browser;
try {
  await build({ ...config, plugins: [probe] });
  assert.equal(hit.size, extended ? 4 : 3);
  server = await preview({ ...config, preview: { host: "127.0.0.1", port: 0, open: false } });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  console.log("Chromium", browser.version());
  const url = server.resolvedUrls.local[0];
  if (paths) {
    const { runPaths } = await import("./paths.mjs");
    await runPaths(browser, url);
  } else if (extended) {
    const { runExtended } = await import("./extended.mjs");
    await runExtended(browser, url, notices);
  } else
    await Promise.all(
      ["user", "update", "create", "archive"].map(async (op) => {
        for (const c of (guidance ? guidanceCases : cases).filter((cell) => cell.op === op)) {
          try {
            console.log(c.key, await observe(browser, url, c));
          } catch (e) {
            process.exitCode = guidance ? 2 : 1;
            console.error(c.key, "INCONCLUSIVE", e.message.slice(0, 340));
          }
        }
      }),
    );
} finally {
  await browser?.close();
  await server?.close();
  await rm(outDir, { recursive: true, force: true });
}
