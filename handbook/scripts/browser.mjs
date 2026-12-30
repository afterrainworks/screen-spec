import { chromium } from "playwright-core";
import { readdirSync, existsSync } from "node:fs";
import { PNG } from "pngjs";
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
const root = resolve("dist");
const planning = existsSync("src/scenarios.json");
const paths = [
  "",
  ...readdirSync(root)
    .filter((f) => existsSync(root + "/" + f + "/index.html"))
    .map((f) => f + "/"),
];
const errors = [];
const b = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "google-chrome",
  args: ["--disable-gpu"],
});
try {
  for (const width of [390, 1440, 320, 375, 430, 768, 844, 1024, 1366]) {
    const mobile = width <= 844;
    const p = await b.newPage({
      viewport: { width, height: width === 844 ? 390 : 880 },
      isMobile: mobile,
      hasTouch: mobile,
      locale: "ja-JP",
      colorScheme: "light",
    });
    p.setDefaultTimeout(8000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (route) => {
      const url = new URL(route.request().url());
      const path = resolve(root, "." + url.pathname + (url.pathname.endsWith("/") ? "index.html" : ""));
      if (url.origin !== "https://guide.test" || !path.startsWith(root + sep) || !existsSync(path)) {
        errors.push(url.pathname);
        return route.abort();
      }
      return route.fulfill({ path });
    });
    const open = (path) => p.goto("https://guide.test/" + path);
    const click = (el) => (mobile ? el.tap() : el.click());
    await open("");
    const choices = planning ? ["29日超過", "13日超過", "20日前"] : ["このブラウザ", "本人限定"];
    for (const [i, label] of choices.entries()) {
      await click(p.locator(".controls button").nth(i));
      assert.ok((await p.innerText(".answer:visible")).includes(label));
      assert.equal(await p.locator(".controls [aria-pressed=true]").count(), 1);
    }
    const cloud = p.locator(".answer:visible a").first();
    await click(cloud);
    assert.equal(decodeURIComponent(new URL(p.url()).hash), "#クラウドで保存を確認する");
    await open("");
    const menu = p.locator(".sl-menu-button");
    if (await menu.isVisible()) {
      const box = await menu.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width, "Menu outside viewport at " + width);
    }
    const theme = async (value) => {
      if (await menu.isVisible()) await click(menu);
      await p.locator("select:visible").first().selectOption(value);
      if (await menu.isVisible()) await click(menu);
      await p.locator("html[data-theme=" + value + "]").waitFor();
    };
    await theme("dark");
    if (await menu.isVisible()) {
      await click(menu);
      const slug = planning ? "daily" : "review";
      await click(p.locator('#starlight__sidebar a[href="/' + slug + '/"]').first());
      await p.waitForURL("**/" + slug + "/");
      await p.goBack();
    }
    if (mobile) await click(p.locator("[data-open-modal]"));
    else await p.keyboard.press("Control+k");
    await p
      .locator("dialog input:visible")
      .first()
      .fill(planning ? "復元" : "保存");
    const target = planning ? "verify" : "reopen";
    await click(p.locator('dialog a[href*="' + target + '"]').first());
    await p.waitForURL("**/" + target + "/**");
    await p.goBack();
    if ([375, 1440].includes(width)) await theme("light");
    for (const path of paths) {
      await open(path);
      assert.equal(await p.locator("h1").count(), 1);
      assert.equal(await p.locator(".eyebrow a").first().getAttribute("href"), "/");
      assert.equal(
        await p.locator(".brand").getAttribute("href"),
        "https://afterrainworks.memorablepistachio32.chatgpt.site/",
      );
      assert.equal(await p.locator(".coast").count(), path ? 0 : 1);
      for (const img of await p.locator(".brand img, .coast img").all()) {
        await img.evaluate((el) => el.decode());
      }
      if (!path) {
        assert.ok(await p.locator(".coast").evaluate((el) => el.scrollWidth <= el.clientWidth));
      }
      assert.deepEqual(
        await p.evaluate(() => [
          ...(document.documentElement.scrollWidth > document.documentElement.clientWidth
            ? ["overflow"]
            : []),
          ...Array.from(document.links)
            .filter(
              (a) =>
                a.hash &&
                a.pathname === location.pathname &&
                a.origin === location.origin &&
                !document.getElementById(decodeURIComponent(a.hash.slice(1))),
            )
            .map((a) => a.hash),
        ]),
        [],
        width + " " + path,
      );
      if ([375, 390, 1366, 1440].includes(width)) {
        await p.addScriptTag({ path: "node_modules/axe-core/axe.min.js" });
        const violations = await p.evaluate(async () =>
          (
            await window.axe.run(document, {
              runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
            })
          ).violations.map((v) => [v.id, v.nodes[0].target]),
        );
        assert.deepEqual(violations, [], path + JSON.stringify(violations));
        if (!path) {
          // Compare the panel palette and its selected control, independent of glyph rasterization.
          const dark = [390, 1366].includes(width);
          const expected = dark ? ["152c50", "a5caff"] : ["edf4ff", "113cbf"];
          const png = PNG.sync.read(await p.locator(".sample").screenshot({ animations: "disabled" }));
          for (const color of expected) {
            let hits = 0;
            for (let j = 0; j < png.data.length; j += 4)
              if (png.data.readUIntBE(j, 3) === parseInt(color, 16)) hits++;
            assert.ok(
              hits > png.width * png.height * (color === expected[0] ? 0.4 : 0.008),
              "Check color " + color,
            );
          }
          if (planning) {
            const rail = PNG.sync.read(await p.locator(".rail:visible").screenshot());
            const band = [...Array(rail.width).keys()].map((x) =>
              rail.data.readUIntBE((Math.floor(rail.height / 2) * rail.width + x) * 4, 3),
            );
            const orange = band.filter((c) => c === 0xffb971 || c === 0xac4300).length / rail.width;
            assert.ok(orange > 0.05 && orange < 0.115, "Deadline stripe width " + orange);
          }
        }
      }
    }
    console.log(width, paths.length, "pages OK");
    await p.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
