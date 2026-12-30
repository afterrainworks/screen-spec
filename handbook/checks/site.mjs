import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const [slug, title] of [
  ["", "最初の画面を作る"],
  ["reopen", "保存した画面を探す"],
  ["review", "変更をレビューする"],
  ["handover", "承認版を引き継ぐ"],
  ["legacy", "旧DSLを保守する"],
]) {
  test(title, () => {
    const html = readFileSync("dist/" + slug + "/index.html", "utf8");
    assert.ok(html.includes(title));
    assert.match(html, /lang="ja"/);
    assert.match(html, /afterrainworks/);
    if (!slug) assert.ok(html.includes("ローカル版"));
  });
}
