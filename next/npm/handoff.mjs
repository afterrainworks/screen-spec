import { sample } from "./example.mjs";
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function handoff(d, version, src = []) {
  const title = esc(d.id + "　" + d.title),
    list = d.t === 1;
  const table = (k, x) => '<div class="prop"><b>' + k + "</b><span>" + esc(x) + "</span></div>";
  let sheets = "";
  if (d.pages?.length) {
    const groups = d.pages.flatMap((p, n) => {
      const rows = d.fields.filter((f) => p.boxes[f[0]]);
      return Array.from({ length: Math.ceil(rows.length / 8) }, (_, j) => ({
        p,
        n,
        rows: rows.slice(j * 8, j * 8 + 8),
      }));
    });
    sheets = groups
      .map(({ p, n, rows }, j) => {
        const ratio = Math.min(100, (64 * p.w) / p.h);
        return (
          '<section><div class="meta"><b>' +
          title +
          "　承認版 v" +
          version +
          "</b>　／　画像 " +
          (n + 1) +
          "　・　" +
          (j + 1) +
          " / " +
          groups.length +
          '</div><div class="artScroll"><div class="art" style="width:' +
          ratio +
          '%"><img alt="画像 ' +
          (n + 1) +
          '" src="' +
          src[n] +
          '">' +
          rows
            .map(([id, name]) => {
              const [x, y, w, h] = p.boxes[id];
              return (
                '<a id="spot-' +
                id +
                '" href="#def-' +
                id +
                '" aria-label="' +
                id +
                " " +
                esc(name) +
                '" style="left:' +
                (100 * x) / p.w +
                "%;top:" +
                (100 * y) / p.h +
                "%;width:" +
                (100 * w) / p.w +
                "%;height:" +
                (100 * h) / p.h +
                '%"><b>' +
                id +
                "</b></a>"
              );
            })
            .join("") +
          '</div></div><h2>項目定義</h2><div class="scroll"><table><thead><tr><th>項目ID</th><th>項目名</th><th>取得元</th><th>制約</th><th>送信先</th></tr></thead><tbody>' +
          rows
            .map(
              ([id, ...cells]) =>
                '<tr id="def-' +
                id +
                '"><td><a href="#spot-' +
                id +
                '">' +
                id +
                "</a></td>" +
                cells.map((x) => "<td>" + esc(x === "DISPLAY_ONLY" ? "送信禁止" : x) + "</td>").join("") +
                "</tr>",
            )
            .join("") +
          '</tbody></table></div><footer><a href="#top">概要へ</a>　' +
          esc(d.id) +
          "　v" +
          version +
          "　・　" +
          (j + 1) +
          " / " +
          groups.length +
          "</footer></section>"
        );
      })
      .join("");
  } else
    for (let i = 0; i < d.fields.length; i += 8) {
      const fields = d.fields.slice(i, i + 8);
      const tag = (n, id) => '<a href="#' + n + "-" + id + '">' + id + "</a>";
      sheets +=
        '<section><div class="meta"><b>' +
        title +
        "</b>　承認版 v" +
        version +
        "　／　配置例 " +
        (i / 8 + 1) +
        " ・ " +
        (i + 1) +
        "–" +
        (i + fields.length) +
        " / " +
        d.fields.length +
        "項目</div>" +
        '<div class="design"><div class="brand">Store Desk　 /　管理画面</div><div class="page"><strong>' +
        esc(d.title) +
        '</strong><div class="form"><b>' +
        (list ? "検索結果" : d.t === 0 ? "検索条件" : d.id === "S005" && !i ? "基本情報・住所" : "登録内容") +
        '</b><div class="' +
        (list ? "list" : "grid") +
        '">' +
        fields
          .map(
            ([id, label, , rule]) =>
              '<a class="field" id="spot-' +
              id +
              '" href="#def-' +
              id +
              '"><span>' +
              esc(label) +
              (rule.includes("必須") ? " <em>必須</em>" : "") +
              "</span><code>" +
              id +
              '</code><div class="' +
              (list || rule === "参照専用" || [2, 5].includes(d.t) ? "flat" : "") +
              '">' +
              esc(
                d.t === 0
                  ? "—"
                  : (sample[label] ?? (label.endsWith("ID") ? "ID-0128" : label === "状態" ? "有効" : "—")),
              ) +
              "</div></a>",
          )
          .join("") +
        "</div></div><aside>戻る　　 <b>" +
        ["検索", "詳細を見る", "一覧に戻る", "登録する", "変更を保存", "確定する"][d.t] +
        "</b></aside></div></div>" +
        '<h2>項目定義</h2><div class="scroll"><table><thead><tr><th>配置へ</th><th>項目名</th><th>取得元</th><th>制約</th><th>送信先</th></tr></thead><tbody>' +
        fields
          .map(
            ([id, ...cells]) =>
              '<tr id="def-' +
              id +
              '"><td>' +
              tag("spot", id) +
              "</td>" +
              cells.map((v) => "<td>" + esc(v === "DISPLAY_ONLY" ? "送信禁止" : v) + "</td>").join("") +
              "</tr>",
          )
          .join("") +
        '</tbody></table></div><footer><a href="#top">概要へ</a>　・　' +
        esc(d.id) +
        "　v" +
        version +
        "　・　配置例 " +
        (i / 8 + 1) +
        "</footer></section>";
    }
  return (
    '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    title +
    " 承認版 v" +
    version +
    "</title><style>" +
    style +
    '</style><main id="top"><small>SCREEN SPEC　 /　画面仕様書</small><h1>' +
    title +
    "</h1><p>承認版 v" +
    version +
    "　・　" +
    d.fields.length +
    (d.approvedBy ? " 項目</p>" + table("承認者", d.approvedBy) : " 項目　・　模擬データ</p>") +
    (!d.approvedAt && d.pages?.length
      ? "<p>提出形式の見本です。台帳上の下書きとは独立した模擬承認版です。</p>"
      : "") +
    table("目的", d.purpose) +
    table("設計担当", d.owner) +
    table("利用権限", d.permission) +
    "<h2>イベント　E01</h2>" +
    table("イベント名", d.event) +
    table("実行条件", d.when) +
    table("成功時", d.success) +
    table("失敗・復帰", d.fail) +
    table("遷移先", d.to) +
    table("受入例", d.test) +
    (d.note ? table("指摘", d.note) + table("回答", d.answer) : "") +
    table("確認結果", d.review || "承認済み（模擬）") +
    (d.pages?.length
      ? '<p class="guide">画像の枠と定義表のIDを選ぶと相互に移動できます。印刷時は同じIDで照合してください。</p>' +
        table("画像数", d.pages.length) +
        table(
          "承認日時",
          d.approvedAt
            ? new Date(d.approvedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) + " JST"
            : "模擬承認",
        )
      : '<p class="guide">画面内の項目を選ぶと定義行へ、表のIDを選ぶと配置へ移動します。印刷時は同じIDで照合してください。画面は項目順に作成した配置例です。実際のデザイン原本との一致は未確認です。</p>') +
    (d.contract?.links?.length
      ? "<h2>API対応</h2>" +
        d.contract.links
          .map((l) =>
            table(
              "対応",
              [l.id, l.name, l.side, l.route, l.status, l.field, l.type, l.title, "v" + l.version].join(
                " · ",
              ),
            ),
          )
          .join("")
      : "") +
    sheets +
    "</main></html>"
  );
}
const style = `
.art{position:relative;margin:0 auto}.art img{display:block;width:100%}.art a{position:absolute;border:1.5px solid #b52039;border-radius:3px}.art b{position:absolute;right:0;top:0;font:700 12px/1.3 monospace;background:white;color:#a21228;border:1px solid;padding:0 2px}.art a:is(:hover,:focus,:target){outline-offset:-2px;background:transparent;outline:2px solid #5032af}tr:target{background:#f0eafe;outline:2px solid #5032af}
@media screen{main section:last-child{margin-bottom:0}main{padding-bottom:calc(32px + env(safe-area-inset-bottom,0px))!important}.artScroll{overflow:auto}.art{min-width:600px}}
@media print{.art b{font-size:9pt}.art a{border:1pt solid #961932}section table{font-size:9pt}section footer{margin:6px 0}}

*{box-sizing:border-box}body{margin:0;background:#f3f5fa;color:#203047;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}main{max-width:860px;padding:32px;margin:auto;background:white}small,.meta,footer{color:#5f6580}h1{font-size:26px;margin:12px 0}h2{font-size:17px;margin:22px 0 8px}p{margin:10px 0 18px}.guide{background:#f3efff;border-left:3px solid #8163cc;padding:14px}.prop{display:grid;grid-template-columns:100px 1fr;gap:8px;padding:8px 0;border-bottom:1px solid #e0e5ed;font-size:14px;white-space:pre-wrap}section{margin:36px 0;border-top:2px solid #4e4c84;padding-top:12px}.meta{font-size:14px;margin-bottom:12px}a{color:#5a3b99}a:not(.art a):focus-visible,:target:not(main,.art a){outline:2px solid #ad4b19;outline-offset:-2px;background:#fff3cd!important}tr,.field{scroll-margin:30vh}.design{background:#f3f6fa;border:1px solid #dce2ee;border-radius:10px;overflow:hidden}.brand{background:#203a55;color:white;padding:10px 16px;font-weight:600}.page{padding:14px}.form{margin:10px 0;padding:12px;background:white;border:1px solid #dce4ed;border-radius:6px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:4px}.field{display:block;color:#203b57;text-decoration:none;padding:6px;border-radius:5px;font-size:14px}.field:hover{background:#eee8ff}.field div{margin-top:4px;border:1px solid #ced8e3;border-radius:4px;padding:4px 8px}.flat{background:#f1f4f8}.list .field{display:grid;grid-template-columns:1fr 55px 1fr;align-items:center}code{float:right;padding:0 5px;background:#ede8ff;color:#573793}em{color:#a53144;font-size:12px;font-style:normal}aside{text-align:right;font-size:13px}aside b{background:#235b9b;padding:5px 12px;color:white;border-radius:5px}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;table-layout:fixed;min-width:580px;font-size:14px}th,td{padding:8px;border:1px solid #d6deea;text-align:left}th{background:#eff2f8}th:first-child{width:70px}td a{display:block}footer{font-size:13px;margin-top:12px}
@media screen and (max-width:560px){main{padding:16px}.grid{grid-template-columns:1fr}.prop{grid-template-columns:80px 1fr}td a{padding:12px 0}}
@page{size:A4;margin:12mm}@media print{*{print-color-adjust:exact}body,main{background:white;margin:0;padding:0}section{break-before:page;margin:0;padding-top:6px}.field,table,.meta{font-size:9pt}.field{padding:3px 6px}.field div,.page,.form{padding:4px 8px}.scroll{overflow:visible}th,td{padding:4px}tr,.field,.prop{break-inside:avoid}footer a{display:none}h2{margin-top:10px}table{min-width:0}}
`;
