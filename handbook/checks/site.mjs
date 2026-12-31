import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
for (const [slug, title] of [
  ["", "最初の画面を作る"],
  ["reopen", "保存した画面を探す"],
  ["review", "変更をレビューする"],
  ["handover", "承認版を引き継ぐ"],
]) {
  test(title, () => {
    const html = readFileSync("dist/" + slug + "/index.html", "utf8");
    assert.ok(html.includes(title));
    assert.match(html, /lang="ja"/);
    assert.match(html, /afterrainworks/);
    if (!slug) assert.ok(html.includes("ローカル版"));
  });
}

test("current product introduction and retired guide exclusion", () => {
  const html = readFileSync("dist/index.html", "utf8");
  assert.ok(html.includes("画面詳細設計書の作成・管理・レビューを効率化するツールです。"));
  assert.ok(html.includes("画面仕様を構造化データとして管理し、設計・実装・テスト間の整合性を高めます。"));
  assert.equal((html.match(/<h1(?:\s|>)/g) || []).length, 1);
  assert.ok(!existsSync("dist/legacy"));
  assert.ok(!existsSync("dist/plain/legacy.md"));
  for (const file of readdirSync("src/content/docs").filter(f => f.endsWith(".md"))) {
    const slug = file === "index.md" ? "" : file.slice(0, -3) + "/";
    const rendered = readFileSync("dist/" + slug + "index.html", "utf8");
    const plain = readFileSync("dist/plain/" + file, "utf8");
    for (const content of [rendered, plain]) {
      assert.doesNotMatch(content, /OpenAPI\s*ライク|言語仕様|旧DSLを保守する|href="\/legacy\//);
    }
  }
});
