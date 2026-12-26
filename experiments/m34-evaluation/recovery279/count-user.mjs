// Start at repository root after building the Viewer. Optional second worktree path for comparisons.
import { build, preview } from "vite";
import { chromium, expect } from "@playwright/test";
import { resolve, join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const outDir = await mkdtemp(join(tmpdir(), "user279-"));
const options = {
  root: resolve(process.argv[2] ?? ".", "apps/viewer"),
  base: "/",
  logLevel: "error",
  build: { outDir, emptyOutDir: true },
};
let server,
  browser,
  hits = 0;
const probe = {
  name: "count-user",
  enforce: "pre",
  transform(code, id) {
    if (!id.endsWith("/src/UserReview.tsx")) return;
    const marker = "const [request] = out;";
    assert.equal(code.split(marker).length, 2);
    hits++;
    return code.replace(marker, marker + "\nvoid window.count279(request.api,request.args[0]);");
  },
};
async function run(width, route) {
  const ctx = await browser.newContext({ viewport: { width, height: 850 } });
  const sent = [],
    errors = [];
  try {
    ctx.setDefaultTimeout(5000);
    ctx.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));
    ctx.on("request", (r) => {
      if (r.method() !== "GET") errors.push(r.method());
    });
    await ctx.exposeFunction("flush279", () => true);
    await ctx.exposeBinding("count279", ({ page }, api, id) => sent.push({ page, api, id }));
    const url = server.resolvedUrls.local[0] + "?screen=user-edit&userId=u-002";
    const ui = (p) => p.getByRole("region", { name: "ユーザー編集" });
    const edit = (p) => ui(p).getByRole("button", { name: "編集する" });
    const ready = async (p) => {
      await p.goto(url);
      await edit(p).click();
      await p.getByLabel("氏名", { exact: true }).fill("試験花子");
      await p.getByLabel("模擬応答").selectOption("unknown");
    };
    const submit = (p) =>
      ui(p)
        .locator("form")
        .evaluate((f) => f.requestSubmit());
    const state = (p) => expect(ui(p).getByRole("status")).toContainText("更新結果を確認してください");
    const a = await ctx.newPage(),
      b = await ctx.newPage();
    await Promise.all([ready(a), ready(b)]);
    if (route === "race") await Promise.all([submit(a), submit(b)]);
    else {
      await submit(a);
      await state(a);
      if (route === "stale") {
        // Try to submit the second form only if it actually survived the storage event.
        await expect
          .poll(
            async () => (await ui(b).getByRole("status").count()) || (await ui(b).locator("form").count()),
          )
          .toBeTruthy();
        if (await ui(b).locator("form").count())
          await ui(b).evaluate((el) => el.querySelector("form")?.requestSubmit());
      }
    }
    await Promise.all([state(a), state(b)]);
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    // Drain earlier notifications from both renderers before reading the final count.
    for (const p of [a, b]) await p.evaluate(() => window.flush279());
    for (const r of sent) {
      assert.equal(r.api, "Users.updateUserById");
      assert.equal(r.id, "u-002");
    }
    assert.deepEqual(errors, []);
    console.log(width, route, "requests", sent.length, "tabs", new Set(sent.map((r) => r.page)).size);
    if (sent.length !== 1) process.exitCode ||= 1;
  } finally {
    await ctx.close();
  }
}
try {
  await build({ ...options, plugins: [probe] });
  assert.equal(hits, 1);
  server = await preview({ ...options, preview: { host: "127.0.0.1", port: 0, open: false } });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [1280, 320])
    for (const route of ["race", "race", "race", "stale"]) {
      try {
        await run(width, route);
      } catch (e) {
        process.exitCode = 2;
        console.error(width, route, "INCONCLUSIVE", e.message.slice(0, 180));
      }
    }
} finally {
  await browser?.close();
  await server?.close();
  await rm(outDir, { recursive: true, force: true });
}
