import { readFileSync, appendFileSync } from "node:fs";
import { compare, unknown } from "./judge.mjs";
import { cases } from "./expected.mjs";
const { BASE, HEAD, GITHUB_STEP_SUMMARY, RUNNER_TEMP, GITHUB_RUN_ATTEMPT } = process.env;
function load(side) {
  try {
    const r = JSON.parse(readFileSync(RUNNER_TEMP + "/" + side + ".json", "utf8"));
    if (r.sha !== (side === "base" ? BASE : HEAD)) return unknown("SHA不一致");
    if (r.status === "unknown") return r;
    if (
      r.observations.length !== cases.reduce((n, c) => n + c.steps.length, 0) ||
      r.observations.length === 0
    )
      return unknown("必須手順の不足");
    if (side === "head" && r.status === "pass" && (r.probes?.length !== 6 || r.controls?.length !== 4))
      return unknown("対照試験の不足");
    return r;
  } catch {
    return unknown("ビルド・ブラウザ・レポートを確認");
  }
}
const base = load("base"),
  head = load("head");
const verdict = compare(base, head);
const md = [
  `## Cart 注文照合（試行）　${{ pass: "一致", fail: "不一致・保留", unknown: "判定不能・保留" }[verdict.status]}`,
  `base \`${BASE}\` / head \`${HEAD}\``,
  "各SHAで DSL・生成器・React・期待表を固定。導入前のbaseはheadの照合器と期待表を使用。再実行時は初回結果も確認。",
  `試行 ${GITHUB_RUN_ATTEMPT ?? 1}。必須ケース ${cases.map((c) => c.id).join(", ")}。初回不一致を自動免除しない。`,
];
const show = (x) =>
  JSON.stringify(x).replaceAll("|", "/").replaceAll("`", "").replaceAll("<", "&lt;").slice(0, 500);
function details(title, rows, fault = false) {
  if (!rows?.length) return;
  md.push("### " + title);
  for (const d of rows) {
    md.push(
      `**${d.id}**　${d.origin ?? ""}　Cart / ${d.location ?? "行未観測"}　${d.owner}　最初の差 #${d.step} ${d.field}　禁止操作成立 ${d.violation ?? "なし"}`,
      `操作　${d.path.join(" → ")}`,
      `期待 / Runtime / DOM　\`${show(d.values)}\`　要求　\`${show(d.requests)}\``,
      `\`CHROMIUM=/usr/bin/google-chrome CASE=${d.id} ${fault ? "FAULT=" + d.id + " " : ""}node apps/viewer/experiments/checkout/pr/run.mjs\``,
    );
  }
}
for (const [side, r] of [
  ["base", base],
  ["head", head],
]) {
  md.push(`${side}　${r.status}　${r.reason ?? ""}　未観測警告 ${r.warnings.join(", ") || "なし"}`);
}
if (verdict.reason) md.push(verdict.reason);
details("head の差", verdict.differences);
details("base の差（baseで再生）", base.differences);
if (verdict.changes.length)
  md.push("### 期待表の変更。POとQAが理由を確認", ...verdict.changes.map((c) => show(c)));
if (head.example) md.push("### 正当な変更の対照　搬入を任意にした場合", show(head.example));
details("検出力の対照（意図的な故障・修復済み）", head.probes, true);
if (head.controls) md.push("判定不能の対照　" + head.controls.join("、"));
appendFileSync(GITHUB_STEP_SUMMARY, md.join("\n\n") + "\n");
console.log("M40.1 verdict", verdict.status);
if (verdict.status !== "pass") process.exitCode = verdict.status === "unknown" ? 2 : 1;
