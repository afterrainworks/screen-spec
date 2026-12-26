# M40.1　注文確認のPR照合

既存 CI と並行する試行。ブランチ保護は変更しない。通常CIの Markdown 除外には Cart の原本である docs/domain/action-grammar.md が含まれる。管理画面やエディタ向けの絞り込みもこのジョブには適用しない。仕様、React、両方、期待表、観測器、共通処理、影響不明のいずれの変更でも全例を実行する。

## 再現

Node、pnpm、Rust、Chrome を準備し、リポジトリ直下で実行する。Chrome の場所は環境に合わせる。

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build:packages
cargo build --manifest-path crates/screen-model/Cargo.toml --bin screen-check --locked --offline
export CHROMIUM=/usr/bin/google-chrome
node --test apps/viewer/experiments/checkout/pr/judge.node-test.mjs
PROBES=1 node apps/viewer/experiments/checkout/pr/run.mjs
CASE=offer FAULT=offer node apps/viewer/experiments/checkout/pr/run.mjs
```

最後のコマンドは故障の再現なので終了値1を期待する。FAULT を外すと同じ操作列を通常版で試せる。終了値2は判定不能。CIでは個別の結果を一時ファイルに書き、summary.mjs で両SHAを確認して終了値を決める。導入時のみ、照合器のないbaseに head の pr ディレクトリをコピーする。DSL、React、生成器、Runtime は各版でビルドする。

## 読み方

- 架空の椅子1明細、数量2、上限5、見積Aから開始。M39.1 の数量4・6と同意の例、M38.1 の変更後の再同意・重複送信・結果不明の操作を抜粋。期待表は人が独立に保守する。仕様と画面が同じ誤りなら PO と QA が見直す。
- 操作ごとに数量欄の入力文字列、受理値、エラー有無、可視性、両同意、確認・確定可否、状態、要求列を記録。要求は送信順で識別し B@1 は1件目の見積成功、unknown@1 は1件目の注文の結果不明。応答は直近の要求のみ。画面状態と受理値はストア、ボタン・入力・エラーは DOM、要求は模擬通信の記録を読む。Enter はフォームの送信イベント。実キーは M39.1 で検査する。
- limit は旧上限、binding は同意交換、required は Runtime だけの任意化、renew は両側の再同意漏れ、once は送信中の再要求、offer は旧見積送信。invalid は上限超過からの訂正。故障は毎回1つで、修復後の同じ経路も確認する。
- 比較対象外は本物の決済・複数明細・再読込・履歴・別タブ・応答順競合・IME・文言。見積IDは送信内容で確認する。定義行が取れない場合は警告。必須の観測、ケース、生成物、実行環境が欠けた場合は保留。既存の注文11経路と欠測2経路は通常 CI の M40/M45 に残す。
- 初回PRの measure.mjs は同じrunnerで既存 M40/M45 と、それに両版の照合を加えた区間を交互に各5回測定する。依存の導入、パッケージビルド、キュー待ちを含むジョブ時間は Actions 側で別に確認する。対象PR連続10件の初回結果と再実行を #259 で追い、実績が揃うまで必須化しない。
