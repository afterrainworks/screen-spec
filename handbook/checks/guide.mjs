import { test } from "node:test";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
const read = (path) => readFileSync(path, "utf8");
const pages = readdirSync("src/content/docs").filter((f) => f.endsWith(".md"));
test("all guides have a reviewed date, navigation, a Markdown copy and working internal links", () => {
  for (const file of pages) {
    const slug = file === "index.md" ? "" : file.slice(0, -3) + "/";
    const src = read("src/content/docs/" + file);
    const html = read("dist/" + slug + "index.html");
    assert.match(src, /最終確認　\d{4}年\d+月\d+日/);
    assert.ok(read("astro.config.mjs").includes('"/' + slug + '"'), file);
    const bytes = readFileSync("dist/plain/" + file);
    assert.deepEqual(bytes.subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]), file);
    const markdown = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    assert.equal(
      markdown,
      src.replace(/^---[\s\S]*?---\n/, "# " + src.match(/^title: (.*)$/m)[1] + "\n"),
    );
    assert.ok(html.includes("/plain/" + file));
    for (const [, href] of html.matchAll(/href="(\/[^"?#]*)/g)) {
      assert.ok(existsSync("dist" + href + (href.endsWith("/") ? "index.html" : "")), href);
    }
  }
});
test("the guide's local CLI agrees with the Web editor package", () => {
  const src = read("src/content/docs/setup.md");
  assert.ok(src.includes("node bin/web.mjs --project practice"));
  if (!existsSync("../next/npm/package.json")) return;
  const pkg = JSON.parse(read("../next/npm/package.json"));
  assert.equal(pkg.bin["screen-spec-web"], "bin/web.mjs");
  assert.equal(pkg.scripts.build, "node build.mjs");
  assert.ok(read("../next/npm/bin/web.mjs").includes("4317"));
});
